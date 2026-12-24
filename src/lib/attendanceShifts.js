// Shift accounting for casual workers.
//
// A shift is a window that starts when a worker clocks in and runs up to 10
// hours. Extra clock in/outs within the window are the SAME shift (step-outs,
// mini re-clocks). A new shift begins only when a worker clocks in MORE than 10
// hours after the current shift started (a day shift and then a night shift).
//
// A full shift is an 8-hour day, and the system credits FULL SHIFTS ONLY — there
// are NO half shifts. A shift runs in a 10-hour window from clock-in; the extra
// 2 hours beyond the 8-hour day is slack that covers workers who clock in late.
//
// Value, by when the worker FINALLY clocks out (measured from the clock-in):
//   • work the full day — 7h30 or more (≈ 8h), OR never clock out (the system
//     auto-clocks them out at the 10h mark) -> FULL shift (1). The 30-minute
//     grace means leaving a few minutes early from a full day still earns it.
//   • clock out EARLY — before 7h30 -> held for Managing Director approval.
//     Approve = full shift, reject = discarded. Nothing partial is ever paid.
// Step-outs that return are not interruptions — only the final clock-out decides.
// A second (double) shift in a day, and a failed face check, are likewise held
// for Managing Director approval.

export const SHIFT_WINDOW_MIN = 10 * 60;  // 600: the shift window & the 10h auto-clock-out point; a new shift needs a clock-in >10h after the last shift start
export const FULL_MIN = 7 * 60 + 30;      // 450: work this long (≈ the full 8h day, with 30-min grace) → full shift; clock out earlier → held for MD approval

// A day shift starts during the day, a night shift at night. The shift is set by
// the clock-in TIME (Africa/Nairobi), never chosen by hand: a clock-in from
// 05:00 up to 17:00 is a DAY shift, otherwise a NIGHT shift.
export const DAY_START_HOUR = 5;
export const NIGHT_START_HOUR = 17;

// The new shift rules — the full-day requirement and Managing Director approval
// for early, short & double shifts — take effect on this date (Africa/Nairobi).
// Shifts clocked BEFORE it keep the old behaviour: each shift worked counts as
// one full shift, with no approval holds, so already-recorded attendance is not
// re-valued retroactively.
export const SHIFT_RULES_START = "2026-12-02";
const nairobiDate = (ms) => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Nairobi" }).format(new Date(ms));
export function shiftLabelForTime(at) {
  const h = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Nairobi", hour: "2-digit", hourCycle: "h23" }).format(new Date(at)));
  return h >= DAY_START_HOUR && h < NIGHT_START_HOUR ? "DAY" : "NIGHT";
}

// Attribute each of ONE worker's clock events to the "shift day" — the Nairobi
// date of the clock-in that OPENS its ≤10h window. A night shift that crosses
// midnight (clock in before midnight, clock out after) therefore keeps its IN
// and its after-midnight OUT together on the clock-in day, instead of the OUT
// landing on the next calendar day and looking like a fresh 0-shift day.
// A lone OUT whose opening IN isn't in the set (e.g. the previous night's shift,
// fetched outside the range) is dropped rather than shown as an empty day.
// `events` is a single worker's events; returns Map<shiftDay, events[]>.
export function groupByShiftDay(events, { windowMin = SHIFT_WINDOW_MIN } = {}) {
  const wMs = windowMin * 60000;
  const sorted = [...events].sort((a, b) => new Date(a.at) - new Date(b.at));
  const days = new Map();
  let startMs = null, startDay = null;
  for (const e of sorted) {
    const t = new Date(e.at).getTime();
    let day;
    if (e.type === "IN") {
      if (startMs == null || t - startMs > wMs) { startMs = t; startDay = nairobiDate(t); }
      day = startDay;
    } else { // OUT
      if (startMs != null && t - startMs <= wMs) {
        day = startDay; // closes the shift that's open — same shift-day as its IN
      } else {
        startMs = null; startDay = null; // orphan OUT (its IN is out of range) — drop
        continue;
      }
    }
    if (!days.has(day)) days.set(day, []);
    days.get(day).push(e);
  }
  return days;
}

// Group a worker's events (normally one day) into shift windows and value each
// one. Returns shift tallies, payable units, per-shift detail and worked minutes.
export function shiftsFor(events, { windowMin = SHIFT_WINDOW_MIN, fullMin = FULL_MIN, rulesStart = SHIFT_RULES_START, creditOpenToday = true } = {}) {
  const sorted = [...events].sort((a, b) => new Date(a.at) - new Date(b.at));
  const wMs = windowMin * 60000;
  const today = nairobiDate(Date.now());

  let firstIn = null, lastOut = null, openIn = null, minutes = 0;
  const windows = []; // { startMs, startAt, shift, approvalStatus, lastType, lastOutMs }

  for (const e of sorted) {
    const t = new Date(e.at).getTime();
    if (e.type === "IN") {
      if (!firstIn) firstIn = e.at;
      const cur = windows[windows.length - 1];
      if (!cur || t - cur.startMs > wMs) {
        windows.push({ startMs: t, startAt: e.at, shift: e.shift || null, approvalStatus: e.approvalStatus || null, approvalReason: e.approvalReason || null, lastType: "IN", lastOutMs: null });
      } else {
        cur.lastType = "IN";
      }
      if (openIn == null) openIn = t;
    } else if (e.type === "OUT") {
      lastOut = e.at;
      const cur = windows[windows.length - 1];
      if (cur) { cur.lastType = "OUT"; cur.lastOutMs = t; }
      if (openIn != null) {
        const m = (t - openIn) / 60000;
        if (m > 0) minutes += Math.min(m, windowMin);
        openIn = null;
      }
    }
  }
  let open = false, autoOut = null;
  if (openIn != null) {
    open = true;
    const endMs = Math.min(openIn + wMs, Date.now());
    const m = (endMs - openIn) / 60000;
    if (m > 0) minutes += Math.min(m, windowMin);
    autoOut = new Date(openIn + wMs).toISOString();
  }

  let full = 0, half = 0, pending = 0, units = 0;
  const details = [];
  windows.forEach((w, i) => {
    // How long until the final clock-out, from the clock-in.
    let endMs, winOpen = false;
    if (w.lastType === "OUT") endMs = w.lastOutMs;
    else { winOpen = true; endMs = Math.min(w.startMs + wMs, Date.now()); } // still clocked in
    // Day/Night: the stored label, else by position. A shift that crosses midnight
    // — it ends on a LATER Nairobi day than it began — is always a NIGHT shift,
    // even when the clock-in fell in the afternoon (which the clock-in-time rule
    // would otherwise read as Day). Matches "starts in the afternoon, ends the
    // next morning = night shift".
    let label = w.shift || (i === 0 ? "DAY" : "NIGHT");
    if (endMs != null && nairobiDate(endMs) > nairobiDate(w.startMs)) label = "NIGHT";
    // Before the rules start date, every shift worked is one full shift (old
    // behaviour) — no half-shifts, no approval holds — so historical attendance
    // reads exactly as it was recorded.
    if (nairobiDate(w.startMs) < rulesStart) {
      full += 1; units += 1;
      details.push({ label, tier: "full", units: 1, open: false, reason: null });
      return;
    }
    const dur = (endMs - w.startMs) / 60000;
    const workedFull = dur >= fullMin; // ≈ 8h (with grace), or the 10h auto-close

    // FULL SHIFTS ONLY — no half shifts. A completed shift (worked the full day,
    // or auto-closed at 10h) is a full shift. An early clock-out is held for MD
    // approval; approved = full shift, rejected = nothing.
    let tier, u = 0;
    if (w.approvalStatus === "PENDING") { tier = "pending"; pending += 1; }
    else if (w.approvalStatus === "REJECTED") { tier = "rejected"; }
    else if (w.approvalStatus === "APPROVED") { tier = "full"; full += 1; u = 1; }
    else if (workedFull) { tier = "full"; full += 1; u = 1; }
    else if (winOpen) {
      // Still clocked in. For TODAY'S shift we credit a full shift the moment the
      // worker clocks in — so closing-day wages can be paid early, before the
      // worker has clocked out. Earlier open shifts stay in-progress until they
      // reach the full day (or auto-close at the 10h mark).
      if (creditOpenToday && nairobiDate(w.startMs) === today) { tier = "full"; full += 1; u = 1; }
      else tier = "inprogress";
    }
    else { tier = "pending"; pending += 1; }        // clocked out early, not yet flagged → held for MD approval
    units += u;
    details.push({ label, tier, units: u, open: winOpen, reason: w.approvalReason || null });
  });

  return {
    full, half, pending,
    units,                                   // payable units = full shifts (no halves)
    shifts: full,                            // full shifts
    labels: details.filter((d) => d.tier === "full").map((d) => d.label),
    details,
    minutes: Math.max(0, Math.round(minutes)),
    firstIn, lastOut, open, autoOut,
  };
}
