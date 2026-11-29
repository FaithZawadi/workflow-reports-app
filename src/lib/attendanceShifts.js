// Shift accounting for casual workers.
//
// A "shift" is one clock-IN → clock-OUT pair. A casual who clocks in and out
// twice in a day has worked TWO shifts and is paid for two. To avoid counting a
// short break (clock out, then back in a few minutes later) as a second shift,
// consecutive pairs separated by a gap of at most BREAK_MERGE_MIN are treated
// as one shift. A clock-in with no matching clock-out is auto-closed
// AUTO_OUT_MIN after the clock-in (capped at now) so an unclosed punch still
// counts as one worked shift without running away.

export const AUTO_OUT_MIN = 8 * 60; // auto clock-out 8h after an unclosed clock-in
export const BREAK_MERGE_MIN = 20; // a gap this short between pairs is a break, not a new shift

// Pair a worker's IN→OUT events for a single day and return the shift count,
// worked minutes (breaks excluded), and the day's boundary times.
export function shiftsFor(events, { autoOutMin = AUTO_OUT_MIN, breakMergeMin = BREAK_MERGE_MIN } = {}) {
  const sorted = [...events].sort((a, b) => new Date(a.at) - new Date(b.at));
  let openIn = null, minutes = 0, firstIn = null, lastOut = null, open = false, autoOut = null;
  const pairs = []; // { inMs, outMs } for each completed (or auto-closed) pair, in time order

  for (const e of sorted) {
    if (e.type === "IN") {
      if (!firstIn) firstIn = e.at;
      if (openIn == null) openIn = e.at; // ignore a repeat IN while already clocked in
    } else if (e.type === "OUT") {
      lastOut = e.at;
      if (openIn != null) {
        const inMs = new Date(openIn).getTime();
        const outMs = new Date(e.at).getTime();
        const m = (outMs - inMs) / 60000;
        if (m > 0) { minutes += Math.min(m, 1440); pairs.push({ inMs, outMs }); }
        openIn = null;
      }
    }
  }

  // An unclosed final clock-in is auto-closed 8h later (never past now).
  if (openIn != null) {
    open = true;
    const inMs = new Date(openIn).getTime();
    const endMs = Math.min(inMs + autoOutMin * 60000, Date.now());
    const m = (endMs - inMs) / 60000;
    if (m > 0) { minutes += Math.min(m, autoOutMin); pairs.push({ inMs, outMs: endMs }); }
    autoOut = new Date(inMs + autoOutMin * 60000).toISOString();
  }

  // Count shifts: one per pair, but merge a pair that starts within breakMergeMin
  // of the previous pair's end (a short break within the same shift).
  let shifts = 0;
  for (let i = 0; i < pairs.length; i++) {
    if (i === 0) { shifts = 1; continue; }
    const gap = (pairs[i].inMs - pairs[i - 1].outMs) / 60000;
    if (gap > breakMergeMin) shifts += 1;
  }

  return { shifts, minutes: Math.max(0, Math.round(minutes)), firstIn, lastOut, open, autoOut };
}
