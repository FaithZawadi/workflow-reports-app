// Shift accounting for casual workers.
//
// A shift is a window that starts when a worker clocks in and runs up to 10
// hours. Extra clock in/outs within the window are the SAME shift (step-outs,
// mini re-clocks). A new shift begins only when a worker clocks in MORE than 10
// hours after the current shift started (a day shift and then a night shift).
//
// How much a shift is worth depends on when the worker FINALLY clocks out,
// measured from when they clocked in (shifts can start late, so there is no
// fixed schedule — the clock-in is the start):
//   • clock out within the first quarter (2h)  -> too short: held for Managing
//     Director approval. Counts as nothing until approved (approve = half shift,
//     reject = discarded).
//   • clock out before the halfway point (2h–4h) -> HALF shift (½ rate).
//   • reach the halfway point or later (≥ 4h)     -> FULL shift (full rate),
//     even if they clock out before the full 8–10h ("a shift is a shift if not
//     interrupted before half").
// Step-outs that return are not interruptions — only the final clock-out
// decides the tier. A worker who never clocks out is auto-closed 10h after
// clock-in and credited a full shift.

export const SHIFT_WINDOW_MIN = 10 * 60; // 600: a new shift needs a clock-in >10h after the last shift start
export const QUARTER_MIN = 2 * 60;       // 120: clock out within this → Managing Director approval
export const HALF_MIN = 4 * 60;          // 240: reach this → full shift; between QUARTER and HALF → half shift

// A day shift starts during the day, a night shift at night. The shift is set by
// the clock-in TIME (Africa/Nairobi), never chosen by hand: a clock-in from
// 05:00 up to 17:00 is a DAY shift, otherwise a NIGHT shift.
export const DAY_START_HOUR = 5;
export const NIGHT_START_HOUR = 17;

// The new shift rules — half/full tiers and Managing Director approval for short
// & double shifts — take effect on this date (Africa/Nairobi). Shifts clocked
// BEFORE it keep the old behaviour: each shift worked counts as one full shift,
// with no half-shifts and no approval holds, so already-recorded attendance is
// not re-valued retroactively.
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
      if (startMs != null) {
        day = startDay; // belongs to the open shift — even a night shift that ran
                        // a little past 10h (its clock-out is still its clock-out)
      } else {
        continue; // orphan OUT (its opening IN isn't in the set) — drop, no phantom
      }
    }
    if (!days.has(day)) days.set(day, []);
    days.get(day).push(e);
  }
  return days;
}

// Group a worker's events (normally one day) into shift windows and value each
// one. Returns shift tallies, payable units, per-shift detail and worked minutes.
export function shiftsFor(events, { windowMin = SHIFT_WINDOW_MIN, quarterMin = QUARTER_MIN, halfMin = HALF_MIN, rulesStart = SHIFT_RULES_START } = {}) {
  const sorted = [...events].sort((a, b) => new Date(a.at) - new Date(b.at));
  const wMs = windowMin * 60000;

  let firstIn = null, lastOut = null, openIn = null, minutes = 0;
  const windows = []; // { startMs, startAt, shift, approvalStatus, lastType, lastOutMs }

  for (const e of sorted) {
    const t = new Date(e.at).getTime();
    if (e.type === "IN") {
      if (!firstIn) firstIn = e.at;
      const cur = windows[windows.length - 1];
      // A clock-in opens a NEW shift when it is more than 10h after the current
      // shift started OR its day/night label differs from the current shift's —
      // a DAY shift and a NIGHT shift are always separate shifts, even when the
      // night clock-in comes less than 10h after a late-starting day shift.
      const inLabel = e.shift || shiftLabelForTime(e.at);
      if (!cur || t - cur.startMs > wMs || cur.shift !== inLabel) {
        windows.push({ startMs: t, startAt: e.at, shift: inLabel, approvalStatus: e.approvalStatus || null, approvalReason: e.approvalReason || null, lastType: "IN", lastOutMs: null });
        openIn = t; // the previous shift (if still open) is auto-closed; this one is now open
      } else {
        cur.lastType = "IN";
        if (openIn == null) openIn = t;
      }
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
    const label = w.shift || (i === 0 ? "DAY" : "NIGHT");
    // Before the rules start date, every shift worked is one full shift (old
    // behaviour) — no half-shifts, no approval holds — so historical attendance
    // reads exactly as it was recorded.
    if (nairobiDate(w.startMs) < rulesStart) {
      full += 1; units += 1;
      details.push({ label, tier: "full", units: 1, open: false, reason: null });
      return;
    }
    // How long until the final clock-out, from the clock-in.
    let endMs, winOpen = false;
    if (w.lastType === "OUT") endMs = w.lastOutMs;
    else { winOpen = true; endMs = Math.min(w.startMs + wMs, Date.now()); } // still clocked in
    const dur = (endMs - w.startMs) / 60000;
    const durTier = dur >= halfMin ? "full" : (dur >= quarterMin ? "half" : (winOpen ? "inprogress" : "half"));

    let tier, u = 0;
    if (w.approvalStatus === "PENDING") { tier = "pending"; pending += 1; }
    else if (w.approvalStatus === "REJECTED") { tier = "rejected"; }
    else if (w.approvalStatus === "APPROVED") {
      // Approved — value it like a normal shift by its worked length (so an
      // approved double shift worked in full pays a full shift; a short one half).
      tier = durTier === "full" ? "full" : "half";
      if (tier === "full") { full += 1; u = 1; } else { half += 1; u = 0.5; }
    } else {
      tier = durTier;
      if (tier === "full") { full += 1; u = 1; }
      else if (tier === "half") { half += 1; u = 0.5; }
      // "inprogress" → u stays 0
    }
    units += u;
    details.push({ label, tier, units: u, open: winOpen, reason: w.approvalReason || null });
  });

  return {
    full, half, pending,
    units,                                   // payable units = full + ½·half
    shifts: full,                            // "shifts" (full shifts) — halves are counted separately
    labels: details.filter((d) => d.tier === "full" || d.tier === "half").map((d) => d.label),
    details,
    minutes: Math.max(0, Math.round(minutes)),
    firstIn, lastOut, open, autoOut,
  };
}
