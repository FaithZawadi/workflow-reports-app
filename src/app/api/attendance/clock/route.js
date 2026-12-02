import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { canManageAttendance } from "@/lib/roles";
import { attendanceVisibility } from "@/lib/attendanceScope";
import { SHIFT_WINDOW_MIN, QUARTER_MIN, shiftLabelForTime, SHIFT_RULES_START } from "@/lib/attendanceShifts";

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
    include: { clockEvents: { orderBy: { at: "desc" }, take: 1, select: { type: true } } },
  });
  if (!worker || !worker.active) return Response.json({ error: "Worker not found." }, { status: 404 });
  // A non-admin manager may only clock the workers they registered.
  const { admin, myId } = attendanceVisibility(user);
  if (!admin && worker.registeredById !== myId) return Response.json({ error: "You can only clock workers you registered." }, { status: 403 });

  // Auto-toggle unless an explicit type is given.
  const last = worker.clockEvents[0]?.type || null;
  let type = String(body.type || "").toUpperCase();
  if (type !== "IN" && type !== "OUT") type = last === "IN" ? "OUT" : "IN";

  const selfie = isImg(body.selfie) ? body.selfie : null;
  if (selfie && selfie.length > MAX_IMG) return Response.json({ error: "The selfie is too large." }, { status: 413 });
  const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : null);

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

  const WINDOW_MS = SHIFT_WINDOW_MIN * 60000; // a new shift needs a clock-in >10h after the last shift start
  const QUARTER_MS = QUARTER_MIN * 60000;     // clock-out within this → short shift → MD approval
  // Build the existing shift windows for today from clock-ins. A new window
  // starts when a clock-in is >10h after the current shift OR has a different
  // day/night label — a DAY shift and a NIGHT shift are always separate shifts.
  const windows = [];
  for (const e of todays) {
    if (e.type === "IN") {
      const t = new Date(e.at).getTime();
      const lbl = e.shift || shiftLabelForTime(new Date(e.at));
      const cur = windows[windows.length - 1];
      if (!cur || t - cur.startMs > WINDOW_MS || cur.shift !== lbl) windows.push({ startMs: t, startId: e.id, shift: lbl });
      else cur.lastInMs = t;
    }
  }
  const lastWin = windows[windows.length - 1];

  // Shift is set by the clock-in TIME — a day shift starts in the day, a night
  // shift at night (the manager no longer picks).
  const incomingLabel = type === "IN" ? shiftLabelForTime(when) : null;
  const shift = incomingLabel || "";
  // A clock-in opens a new shift window when it's >10h after the current shift
  // or carries a different day/night label (a night shift after a day shift).
  const startsNewWindow = type === "IN" && (!lastWin || whenMs - lastWin.startMs > WINDOW_MS || lastWin.shift !== incomingLabel);

  // The short/double-shift approval rules only apply from the rules start date;
  // shifts clocked before it are recorded as-is (no approval holds).
  const newRules = dayStr >= SHIFT_RULES_START;

  // A second (double) shift in a day needs Managing Director approval: flag this
  // clock-in as PENDING when it opens a new shift window and one already exists.
  let approvalStatus = null, approvalReason = null;
  if (newRules && type === "IN" && startsNewWindow && windows.length >= 1) {
    approvalStatus = "PENDING";
    approvalReason = "DOUBLE";
  }

  const event = await prisma.clockEvent.create({
    data: {
      workerId: worker.id,
      type,
      ...(at ? { at } : {}),
      lat: num(body.lat),
      lng: num(body.lng),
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

  // A clock-out within the first quarter (2h) of the shift's clock-in makes it a
  // short shift → hold the whole shift for Managing Director approval (flag the
  // shift's opening clock-in, unless it is already flagged/decided).
  let pendingApproval = !!approvalStatus;
  let pendingReason = approvalReason;
  if (newRules && type === "OUT" && lastWin && whenMs - lastWin.startMs <= QUARTER_MS) {
    const startEv = todays.find((e) => e.id === lastWin.startId);
    if (startEv && !startEv.approvalStatus) {
      await prisma.clockEvent.update({ where: { id: lastWin.startId }, data: { approvalStatus: "PENDING", approvalReason: "SHORT" } });
      pendingApproval = true;
      pendingReason = "SHORT";
    } else if (startEv && startEv.approvalStatus === "PENDING") {
      pendingApproval = true;
    }
  }

  return Response.json({ ok: true, type: event.type, at: event.at, workerName: worker.name, shift: event.shift, pendingApproval, approvalReason: pendingReason });
}
