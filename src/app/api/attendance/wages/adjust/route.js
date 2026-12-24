import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { canManageAttendance } from "@/lib/roles";
import { workerWhere } from "@/lib/attendanceScope";
import { recordAudit } from "@/lib/audit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const todayNairobi = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Nairobi" }).format(new Date());

// TEMPORARY backlog window: adjustments are allowed for any day from this date
// up to today (Africa/Nairobi), so wages back to 19 Dec can be corrected. To
// restore the "today only" rule later, set ADJUST_FLOOR to "" (or to today's
// date) — the UI reads the same floor via /api/attendance/wages (adjustFloor).
export const ADJUST_FLOOR = "2026-12-19";
const inAdjustWindow = (day) => {
  const today = todayNairobi();
  if (day > today) return false;
  if (ADJUST_FLOOR && day < ADJUST_FLOOR) return false;
  return true;
};

// Verify the caller may adjust this worker: a manager, and (unless admin/MD) the
// worker is one they registered.
async function scopedWorker(user, workerId) {
  const scope = workerWhere(user); // {} for admin/MD, else { registeredById: me }
  const w = await prisma.worker.findUnique({ where: { id: workerId }, select: { id: true, name: true, kind: true, registeredById: true } });
  if (!w) return { error: Response.json({ error: "Worker not found." }, { status: 404 }) };
  if (scope.registeredById && w.registeredById !== scope.registeredById)
    return { error: Response.json({ error: "That worker isn’t one of yours." }, { status: 403 }) };
  return { worker: w };
}

// POST /api/attendance/wages/adjust — add or remove a payable shift for TODAY.
// Body: { workerId, deltaUnits: 1 | -1, reason? }. Positive adds a shift the
// worker worked but wasn't clocked for (e.g. a double shift); negative removes
// a shift that shouldn't be paid. Only today may be adjusted.
export async function POST(req) {
  let user;
  try {
    user = await requireUser();
    if (!canManageAttendance(user)) return Response.json({ error: "Only a manager can adjust wages." }, { status: 403 });
  } catch (res) {
    return res;
  }

  const b = await req.json().catch(() => ({}));
  const workerId = String(b.workerId || "").trim();
  const delta = Number(b.deltaUnits);
  const reason = String(b.reason || "").trim() || null;
  // The day being corrected — defaults to today; may be any day in the backlog
  // window (ADJUST_FLOOR … today).
  let day = String(b.day || "").trim() || todayNairobi();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) day = todayNairobi();

  if (!workerId) return Response.json({ error: "Missing worker." }, { status: 400 });
  if (!Number.isFinite(delta) || delta === 0 || Math.abs(delta) > 3)
    return Response.json({ error: "Adjustment must be a non-zero number of shifts (±1 to ±3)." }, { status: 400 });
  if (!inAdjustWindow(day))
    return Response.json({ error: ADJUST_FLOOR ? `Only days from ${ADJUST_FLOOR} to today can be adjusted.` : "Only today can be adjusted." }, { status: 400 });

  const { worker, error } = await scopedWorker(user, workerId);
  if (error) return error;

  const created = await prisma.wageAdjustment.create({
    data: { workerId, day, deltaUnits: delta, reason, byId: user.sub, byName: user.name },
  });
  await recordAudit({
    actor: user,
    action: "UPDATE",
    entity: "WAGE_ADJUSTMENT",
    entityId: created.id,
    summary: `${delta > 0 ? "Added" : "Removed"} ${Math.abs(delta)} shift(s) for ${worker.name} on ${day}${reason ? ` — ${reason}` : ""} by ${user.name}`,
  });
  return Response.json({ ok: true, adjustment: { id: created.id, workerId, day, deltaUnits: delta, reason, byName: user.name } });
}

// DELETE /api/attendance/wages/adjust?id=... — undo an adjustment (today only).
export async function DELETE(req) {
  let user;
  try {
    user = await requireUser();
    if (!canManageAttendance(user)) return Response.json({ error: "Only a manager can adjust wages." }, { status: 403 });
  } catch (res) {
    return res;
  }

  const id = new URL(req.url).searchParams.get("id");
  if (!id) return Response.json({ error: "Missing adjustment." }, { status: 400 });
  const adj = await prisma.wageAdjustment.findUnique({ where: { id }, include: { worker: { select: { name: true, registeredById: true } } } });
  if (!adj) return Response.json({ error: "Adjustment not found." }, { status: 404 });
  if (!inAdjustWindow(adj.day)) return Response.json({ error: ADJUST_FLOOR ? `Only adjustments from ${ADJUST_FLOOR} to today can be undone.` : "Only today’s adjustments can be undone." }, { status: 400 });
  const scope = workerWhere(user);
  if (scope.registeredById && adj.worker?.registeredById !== scope.registeredById)
    return Response.json({ error: "That worker isn’t one of yours." }, { status: 403 });

  await prisma.wageAdjustment.delete({ where: { id } });
  await recordAudit({
    actor: user,
    action: "UPDATE",
    entity: "WAGE_ADJUSTMENT",
    entityId: id,
    summary: `Undid shift adjustment (${adj.deltaUnits > 0 ? "+" : ""}${adj.deltaUnits}) for ${adj.worker?.name || "worker"} on ${adj.day} by ${user.name}`,
  });
  return Response.json({ ok: true });
}
