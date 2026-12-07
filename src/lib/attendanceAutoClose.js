import { SHIFT_WINDOW_MIN } from "./attendanceShifts";

// Auto clock-out. Any worker still clocked IN more than 10 hours after their
// clock-in never clocked out, so the system closes the shift for them with a real
// OUT event stamped at the 10-hour mark. The shift then counts as a full shift and
// the worker's next punch starts a fresh shift instead of being read as a late
// clock-out.
//
// This is idempotent: a shift is only closed when the worker's LATEST event is the
// open clock-in, and a clock-out closes it, so re-running does nothing. (A rare
// duplicate OUT under concurrency is harmless — it just closes an already-closed
// shift and scoring ignores it.)
//
// Returns the number of shifts closed.
export async function closeStaleOpenShifts(prisma, { now = Date.now() } = {}) {
  const windowMs = SHIFT_WINDOW_MIN * 60000;
  const workers = await prisma.worker.findMany({
    where: { active: true },
    select: {
      id: true,
      clockEvents: { orderBy: { at: "desc" }, take: 1, select: { type: true, at: true, site: true } },
    },
  });

  const toClose = [];
  for (const w of workers) {
    const last = w.clockEvents[0];
    if (!last || last.type !== "IN") continue;
    const inMs = new Date(last.at).getTime();
    if (now - inMs <= windowMs) continue; // still within the 10h window — leave open
    toClose.push({
      workerId: w.id,
      type: "OUT",
      at: new Date(inMs + windowMs),
      byManagerName: "System · auto clock-out (10h)",
      site: last.site || null,
    });
  }
  if (toClose.length === 0) return 0;
  const r = await prisma.clockEvent.createMany({ data: toClose });
  return r?.count ?? toClose.length;
}
