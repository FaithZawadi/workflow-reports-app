import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { canManageAttendance } from "@/lib/roles";
import { eventWorkerFilter } from "@/lib/attendanceScope";
import { shiftsFor, groupByShiftDay } from "@/lib/attendanceShifts";
import { closeStaleOpenShifts } from "@/lib/attendanceAutoClose";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Kenya is UTC+3 with no DST, so day boundaries are a fixed offset.
const EAT = "+03:00";
const hhmm = (at) => new Date(at).toLocaleTimeString("en-GB", { timeZone: "Africa/Nairobi", hour: "numeric", minute: "2-digit", hour12: true });
const addDays = (iso, n) => { const d = new Date(iso + "T00:00:00" + EAT); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

// The inclusive [from, to] day range (YYYY-MM-DD) for a period anchored on `date`.
function rangeFor(period, date) {
  const d = new Date((date || new Date().toISOString().slice(0, 10)) + "T12:00:00" + EAT);
  if (period === "week") {
    // ISO week: Monday..Sunday containing the date.
    const dow = (d.getUTCDay() + 6) % 7; // 0 = Monday
    const from = addDays(date, -dow);
    return { from, to: addDays(from, 6) };
  }
  if (period === "month") {
    const y = d.getUTCFullYear(), m = d.getUTCMonth();
    const from = `${y}-${String(m + 1).padStart(2, "0")}-01`;
    const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    return { from, to: `${y}-${String(m + 1).padStart(2, "0")}-${String(last).padStart(2, "0")}` };
  }
  return { from: date, to: date }; // day
}

function listDays(from, to) {
  const out = [];
  let cur = from;
  for (let i = 0; i < 400 && cur <= to; i++) { out.push(cur); cur = addDays(cur, 1); }
  return out;
}

// GET /api/attendance/report?period=day|week|month&date=YYYY-MM-DD&site=&format=csv
// Clocking timesheet: hours worked per worker per day over the chosen period,
// with day/week/month totals. Hours come from paired IN→OUT clock events.
export async function GET(req) {
  let user;
  try {
    user = await requireUser();
    if (!canManageAttendance(user)) return Response.json({ error: "Only a manager can view clocking reports." }, { status: 403 });
  } catch (res) {
    return res;
  }

  // Backstop: close any shift still open past the 10h window so the board, the
  // "in now" count and the logs are current even if no cron is wired up. Best-
  // effort — a failure here must not block the report.
  await closeStaleOpenShifts(prisma).catch(() => {});

  const sp = new URL(req.url).searchParams;
  const period = ["day", "week", "month"].includes(sp.get("period")) ? sp.get("period") : "day";
  const date = (sp.get("date") || new Date().toISOString().slice(0, 10)).slice(0, 10);
  const site = sp.get("site") || "";
  const csv = sp.get("format") === "csv";
  const { from, to } = rangeFor(period, date);
  const days = listDays(from, to);

  // Attendance is attributed to the worker's REGISTERED site (not the device /
  // GPS). A manager also only sees the workers they registered (admins see all,
  // and may narrow to one registrar via ?registeredBy=).
  // Fetch one day either side of the range so a night shift that crosses
  // midnight keeps both halves: a shift starting late on `to` clocks out on
  // to+1, and an OUT early on `from` belongs to a shift that started on from-1.
  // Shifts are then attributed to their clock-in day and only in-range days kept.
  const fetchFrom = addDays(from, -1), fetchTo = addDays(to, 1);
  const where = { at: { gte: new Date(fetchFrom + "T00:00:00" + EAT), lte: new Date(fetchTo + "T23:59:59.999" + EAT) } };
  const scope = eventWorkerFilter(user, sp.get("registeredBy") || undefined) || {};
  // Hours-based report covers CASUAL workers only; extra workers (set wage per
  // day) are reported under Extra workers, not here.
  const workerFilter = { kind: "CASUAL", ...(site ? { siteName: site } : {}), ...scope };
  where.worker = workerFilter;

  const events = await prisma.clockEvent.findMany({
    where,
    orderBy: { at: "asc" },
    take: 50000,
    select: { workerId: true, type: true, at: true, shift: true, approvalStatus: true, approvalReason: true, worker: { select: { name: true, jobTitle: true, phone: true, dailyWage: true, siteName: true } } },
  });

  // Collect each worker's events, then attribute them to shift-days (so a night
  // shift that crosses midnight stays whole on its clock-in day).
  const evsByWorker = new Map();
  const byWorker = new Map();
  for (const e of events) {
    if (!byWorker.has(e.workerId)) {
      byWorker.set(e.workerId, { name: e.worker?.name || "—", jobTitle: e.worker?.jobTitle || null, phone: e.worker?.phone || null, dailyWage: e.worker?.dailyWage ?? null, site: e.worker?.siteName || null, days: new Map() });
      evsByWorker.set(e.workerId, []);
    }
    evsByWorker.get(e.workerId).push(e);
  }
  for (const [id, w] of byWorker) w.days = groupByShiftDay(evsByWorker.get(id));

  const workers = [];
  let grandMinutes = 0, grandDays = 0, grandUnits = 0, grandPending = 0;
  for (const [id, w] of byWorker) {
    const perDay = {};
    let totalMinutes = 0, daysPresent = 0, totalUnits = 0, totalFull = 0, totalHalf = 0, totalPending = 0;
    for (const d of days) {
      const evs = w.days.get(d);
      if (!evs || !evs.length) continue;
      const s = shiftsFor(evs);
      perDay[d] = { minutes: s.minutes, firstIn: s.firstIn ? hhmm(s.firstIn) : null, lastOut: s.lastOut ? hhmm(s.lastOut) : null, units: s.units, full: s.full, half: s.half, pending: s.pending, details: s.details, open: s.open, autoOut: s.autoOut ? hhmm(s.autoOut) : null };
      totalMinutes += s.minutes;
      totalUnits += s.units;
      totalFull += s.full; totalHalf += s.half; totalPending += s.pending;
      daysPresent += 1;
    }
    if (daysPresent === 0) continue;
    workers.push({ id, name: w.name, jobTitle: w.jobTitle, phone: w.phone, site: w.site, dailyWage: w.dailyWage, perDay, totalMinutes, daysPresent, totalUnits, totalFull, totalHalf, totalPending });
    grandMinutes += totalMinutes;
    grandDays += daysPresent;
    grandUnits += totalUnits;
    grandPending += totalPending;
  }
  workers.sort((a, b) => a.name.localeCompare(b.name));

  const payload = { period, from, to, days, workers, totals: { minutes: grandMinutes, workerDays: grandDays, units: grandUnits, pending: grandPending, workers: workers.length } };

  if (csv) {
    const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const hrs = (m) => (m / 60).toFixed(2);
    const pay = (units, rate) => (rate == null ? "" : (units * Number(rate)).toFixed(2));
    const shiftNames = (details) => (details || []).map((x) => `${x.label === "NIGHT" ? "Night" : "Day"}${x.tier === "half" ? " ½" : x.tier === "pending" ? " (pending)" : x.tier === "rejected" ? " (rejected)" : ""}`).join(" + ");
    const rows = [];
    if (period === "day") {
      rows.push(["Date", "Worker", "Phone", "Job title", "Site", "First in", "Last out", "Shift(s)", "Full", "Half", "Pending", "Units", "Hours", "Rate/shift", "Pay"]);
      for (const w of workers) { const d = w.perDay[from] || {}; rows.push([from, w.name, w.phone || "", w.jobTitle || "", w.site || "", d.firstIn || "", d.lastOut || "", shiftNames(d.details), d.full || 0, d.half || 0, d.pending || 0, d.units || 0, hrs(w.totalMinutes), w.dailyWage == null ? "" : w.dailyWage, pay(d.units || 0, w.dailyWage)]); }
    } else {
      rows.push(["Worker", "Phone", "Job title", "Site", ...days, "Full", "Half", "Pending", "Units", "Total hours", "Rate/shift", "Pay"]);
      for (const w of workers) rows.push([w.name, w.phone || "", w.jobTitle || "", w.site || "", ...days.map((d) => (w.perDay[d] ? hrs(w.perDay[d].minutes) : "")), w.totalFull, w.totalHalf, w.totalPending, w.totalUnits, hrs(w.totalMinutes), w.dailyWage == null ? "" : w.dailyWage, pay(w.totalUnits, w.dailyWage)]);
    }
    const grandPay = workers.reduce((s, w) => s + (w.dailyWage == null ? 0 : (period === "day" ? (w.perDay[from]?.units || 0) : w.totalUnits) * Number(w.dailyWage)), 0);
    rows.push([]);
    rows.push(["", "", "", "Totals", ...(period === "day" ? [] : days.map(() => "")), "", "", grandPending, grandUnits, hrs(grandMinutes), "", grandPay.toFixed(2)]);
    const body = rows.map((r) => r.map(esc).join(",")).join("\n");
    return new Response(body, {
      status: 200,
      headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="clocking-${period}-${from}.csv"`, "Cache-Control": "no-store" },
    });
  }

  return Response.json(payload);
}
