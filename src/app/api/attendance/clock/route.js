import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { canManageAttendance } from "@/lib/roles";
import { attendanceVisibility } from "@/lib/attendanceScope";
import { SHIFT_WINDOW_MIN, FULL_MIN, shiftLabelForTime, SHIFT_RULES_START } from "@/lib/attendanceShifts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_IMG = 900 * 1024;
const isImg = (s) => typeof s === "string" && /^data:image\/(png|jpe?g|webp);base64,/.test(s);

// POST /api/attendance/clock — record a clock IN or OUT for a worker, taken on
// the manager's phone. When `type` is omitted the punch auto-toggles from the
// worker's last event (IN if they were out, OUT if they were in).
export async function POST(req) {
  let user;
  try {
    user = await requireUser();
    if (!canManageAttendance(user)) return Response.json({ error: "Only a manager can run the clocking station." }, { status: 403 });
  } catch (res) {
    return res;
  }

  const body = await req.json().catch(() => ({}));
  const workerId = String(body.workerId || "").trim();
  if (!workerId) return Response.json({ error: "Pick a worker." }, { status: 400 });
  const worker = await prisma.worker.findUnique({
    where: { id: workerId },
    include: { clockEvents: { orderBy: { at: "desc" }, take: 1, select: { id: true, type: true, at: true, site: true } } },
  });
  if (!worker || !worker.active) return Response.json({ error: "Worker not found." }, { status: 404 });
  // A non-admin manager may only clock the workers they registered.
  const { admin, myId } = attendanceVisibility(user);
  if (!admin && worker.registeredById !== myId) return Response.json({ error: "You can only clock workers you registered." }, { status: 403 });

  const WINDOW_MS = SHIFT_WINDOW_MIN * 60000; // the 10h shift window & auto-clock-out point

  // Auto clock-out: if this worker's last event is a clock-IN more than 10h ago,
  // they never clocked out — close that shift automatically at the 10h mark (a
  // real OUT event) before handling this punch, so it counts as a full shift and
  // their next punch starts a fresh shift instead of being read as a late OUT.
  let last = worker.clockEvents[0]?.type || null;
  const lastEv = worker.clockEvents[0] || null;
  if (lastEv && lastEv.type === "IN" && Date.now() - new Date(lastEv.at).getTime() > WINDOW_MS) {
    const outAt = new Date(new Date(lastEv.at).getTime() + WINDOW_MS);
    await prisma.clockEvent.create({
      data: { workerId: worker.id, type: "OUT", at: outAt, byManagerName: "System · auto clock-out (10h)", site: lastEv.site || null },
    });
    last = "OUT";
  }

  // Auto-toggle unless an explicit type is given.
  let type = String(body.type || "").toUpperCase();
  if (type !== "IN" && type !== "OUT") type = last === "IN" ? "OUT" : "IN";

  const selfie = isImg(body.selfie) ? body.selfie : null;
  if (selfie && selfie.length > MAX_IMG) return Response.json({ error: "The selfie is too large." }, { status: 413 });
  const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : null);

  // Location is MANDATORY for every punch — a clock-in/out must carry a GPS fix.
  const lat = num(body.lat), lng = num(body.lng);
  if (lat == null || lng == null) return Response.json({ error: "Location is required to clock. Turn on location/GPS and try again." }, { status: 400 });

  // Offline punches are queued on the device and synced later, so honour an
  // explicit punch time (`at`) when it's sane: not in the future, not older than
  // 30 days. Otherwise stamp it now.
  let at = undefined;
  if (body.at) {
    const t = new Date(body.at);
    const ms = t.getTime();
    if (Number.isFinite(ms) && ms <= Date.now() + 120000 && ms >= Date.now() - 30 * 86400000) at = t;
  }
  const when = at || new Date();
  const whenMs = when.getTime();

  // This worker's punches for the same (Nairobi) day — used to label the shift,
  // detect a second/double shift, and detect a too-short shift.
  const dayStr = when.toLocaleDateString("en-CA", { timeZone: "Africa/Nairobi" });
  const dayStart = new Date(dayStr + "T00:00:00+03:00");
  const dayEnd = new Date(dayStr + "T23:59:59.999+03:00");
  const todays = await prisma.clockEvent.findMany({
    where: { workerId: worker.id, at: { gte: dayStart, lte: dayEnd } },
    orderBy: { at: "asc" },
    select: { id: true, type: true, at: true, shift: true, approvalStatus: true },
  });

  const FULL_MS = FULL_MIN * 60000;           // work at least this (≈8h) for a full shift; clock out earlier → MD approval
  // Build the existing shift windows for today (10h rule) from clock-ins.
  const windows = [];
  for (const e of todays) {
    if (e.type === "IN") {
      const t = new Date(e.at).getTime();
      const cur = windows[windows.length - 1];
      if (!cur || t - cur.startMs > WINDOW_MS) windows.push({ startMs: t, startId: e.id, shift: e.shift || null });
      else cur.lastInMs = t;
    }
  }
  const lastWin = windows[windows.length - 1];
  const startsNewWindow = type === "IN" && (!lastWin || whenMs - lastWin.startMs > WINDOW_MS);

  // Shift is set by the clock-in TIME — a day shift starts in the day, a night
  // shift at night (the manager no longer picks). A mid-shift re-clock keeps its
  // shift's label.
  let shift = "";
  if (type === "IN") {
    shift = !startsNewWindow && lastWin?.shift ? lastWin.shift : shiftLabelForTime(when);
  }

  // The short/double-shift approval rules only apply from the rules start date;
  // shifts clocked before it are recorded as-is (no approval holds).
  const newRules = dayStr >= SHIFT_RULES_START;

  // Strict face verification — the SERVER decides, it does not simply trust the
  // device's word. The device reports the result of matching the captured selfie
  // against the worker's registered face, but a device with no face models (or a
  // tampered client) can silently report SKIPPED / MATCH and waltz every punch
  // through unverified. So the rule is:
  //   • A worker who HAS a registered face on file must produce a genuine MATCH,
  //     backed by an actual selfie and (when a score is given) a distance within
  //     the match threshold. Anything else — MISMATCH, NOFACE, SKIPPED, a missing
  //     result, a "MATCH" with no selfie, or a score outside the threshold — is a
  //     FAILED entry and is held for Managing Director approval. It does not count
  //     until approved. This closes the bypass where clocking goes through with no
  //     real face check.
  //   • A worker with NO registered face cannot be verified, so the punch passes
  //     through. (Such workers should be re-registered with a face photo.)
  const FACE_MATCH_THRESHOLD = 0.5; // mirrors MATCH_THRESHOLD in faceClient.js
  const hasRegisteredFace = Array.isArray(worker.faceDescriptor) && worker.faceDescriptor.length > 0;
  const faceResult = String(body.faceResult || "").toUpperCase();
  const reportedScore = num(body.matchScore);
  const faceVerified =
    faceResult === "MATCH" &&
    !!selfie &&
    (reportedScore == null || reportedScore <= FACE_MATCH_THRESHOLD);
  const faceFailed = hasRegisteredFace && !faceVerified;

  // Double shift: more than one shift within a 24-HOUR span from the first
  // clocking of the day. This clock-IN opens a new shift window (>10h after the
  // previous shift started); if an earlier shift also started within the last 24h,
  // this is a second/double shift and is held for Managing Director approval.
  // Extra workers are paid a set wage per day, not by hours — the double/short/
  // full-shift rules don't apply to them.
  const isExtra = worker.kind === "EXTRA";

  let isDouble = false;
  if (newRules && !isExtra && type === "IN" && startsNewWindow) {
    const priorShiftIn = await prisma.clockEvent.findFirst({
      where: {
        workerId: worker.id,
        type: "IN",
        at: { gte: new Date(whenMs - 24 * 3600000), lt: new Date(whenMs - WINDOW_MS) },
      },
      select: { id: true },
    });
    isDouble = !!priorShiftIn;
  }

  // Approval holds, flagged on the clock-IN that opens the shift: a failed face
  // check takes priority, otherwise a double shift.
  let approvalStatus = null, approvalReason = null;
  if (type === "IN" && faceFailed) {
    approvalStatus = "PENDING";
    approvalReason = "FACE";
  } else if (isDouble) {
    approvalStatus = "PENDING";
    approvalReason = "DOUBLE";
  }

  const event = await prisma.clockEvent.create({
    data: {
      workerId: worker.id,
      type,
      ...(at ? { at } : {}),
      lat,
      lng,
      selfie,
      matchScore: num(body.matchScore),
      matched: typeof body.matched === "boolean" ? body.matched : null,
      byManagerId: user.sub || null,
      byManagerName: user.name || null,
      deviceLabel: String(body.deviceLabel || "").trim().slice(0, 80) || null,
      site: String(body.site || "").trim().slice(0, 120) || null,
      shift: shift || null,
      approvalStatus,
      approvalReason,
    },
  });

  // Extra worker: paid a set wage per day present (hours ignored). On the FIRST
  // clock-IN of the day, record that day's payment, snapshotting the current
  // wage, site and timing — so a later wage change never alters this day's pay.
  // Keyed unique per worker+day, so extra clock-ins the same day don't double it.
  if (isExtra && type === "IN" && worker.extraWage != null) {
    try {
      await prisma.extraPayment.upsert({
        where: { workerId_date: { workerId: worker.id, date: dayStr } },
        update: {},
        create: {
          workerId: worker.id,
          date: dayStr,
          wage: worker.extraWage,
          site: event.site || worker.siteName || null,
          timing: worker.extraTiming || null,
          recordedById: user.sub || null,
          recordedByName: user.name || null,
        },
      });
    } catch {}
  }

  // Close-out handling for a clock-OUT. The clock-IN that opened this shift is
  // found directly — it may sit on the PREVIOUS calendar day for a shift that ran
  // overnight, so looking it up (not the same-day set) keeps night shifts correct.
  let pendingApproval = !!approvalStatus;
  let pendingReason = approvalReason;
  if (type === "OUT") {
    const openIn = await prisma.clockEvent.findFirst({
      where: { workerId: worker.id, type: "IN", at: { lte: when } },
      orderBy: { at: "desc" },
      select: { id: true, at: true, shift: true, approvalStatus: true, approvalReason: true },
    });
    if (openIn && whenMs - new Date(openIn.at).getTime() <= WINDOW_MS) {
      const inMs = new Date(openIn.at).getTime();
      const inDay = new Date(inMs).toLocaleDateString("en-CA", { timeZone: "Africa/Nairobi" });
      const inRules = inDay >= SHIFT_RULES_START;

      // A shift that crosses midnight (clock-out on a later day than the clock-in)
      // is a NIGHT shift — relabel the opening clock-in (only DAY→NIGHT).
      if (dayStr > inDay && openIn.shift !== "NIGHT") {
        await prisma.clockEvent.update({ where: { id: openIn.id }, data: { shift: "NIGHT" } });
      }

      // Hold the shift for the Managing Director when needed, flagged on the
      // opening clock-in. Priority: a failed face check on this clock-out, else an
      // EARLY clock-out — the worker left before the full 8h day (< 7h30). Full
      // shifts only: an early clock-out counts nothing until the MD approves it.
      const worked = whenMs - inMs;
      let hold = null;
      if (faceFailed) hold = "FACE";
      else if (inRules && !isExtra && worked < FULL_MS) hold = "SHORT";
      if (hold && !openIn.approvalStatus) {
        await prisma.clockEvent.update({ where: { id: openIn.id }, data: { approvalStatus: "PENDING", approvalReason: hold } });
        pendingApproval = true;
        pendingReason = hold;
      } else if (openIn.approvalStatus === "PENDING") {
        pendingApproval = true;
        pendingReason = openIn.approvalReason || pendingReason;
      }
    }
  }

  return Response.json({ ok: true, type: event.type, at: event.at, workerName: worker.name, shift: event.shift, pendingApproval, approvalReason: pendingReason });
}
