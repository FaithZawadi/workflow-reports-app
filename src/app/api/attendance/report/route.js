import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { canManageAttendance } from "@/lib/roles";
import { eventWorkerFilter } from "@/lib/attendanceScope";
import { shiftsFor } from "@/lib/attendanceShifts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Kenya is UTC+3 with no DST, so day boundaries are a fixed offset.
const EAT = "+03:00";
const dayOf = (at) => new Date(at).toLocaleDateString("en-CA", { timeZone: "Africa/Nairobi" });
const hhmm = (at) => new Date(at).toLocaleTimeString("en-GB", { timeZone: "Africa/Nairobi", hour: "2-digit", minute: "2-digit" });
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
  const where = { at: { gte: new Date(from + "T00:00:00" + EAT), lte: new Date(to + "T23:59:59.999" + EAT) } };
  const scope = eventWorkerFilter(user, sp.get("registeredBy") || undefined) || {};
  const workerFilter = { ...(site ? { siteName: site } : {}), ...scope };
  if (Object.keys(workerFilter).length) where.worker = workerFilter;

  const events = await prisma.clockEvent.findMany({
    where,
    orderBy: { at: "asc" },
    take: 50000,
    select: { workerId: true, type: true, at: true, shift: true, worker: { select: { name: true, jobTitle: true, phone: true, dailyWage: true, siteName: true } } },
  });

  // Group events by worker then day.
  const byWorker = new Map();
  for (const e of events) {
    if (!byWorker.has(e.workerId)) byWorker.set(e.workerId, { name: e.worker?.name || "—", jobTitle: e.worker?.jobTitle || null, phone: e.worker?.phone || null, dailyWage: e.worker?.dailyWage ?? null, site: e.worker?.siteName || null, days: new Map() });
    const w = byWorker.get(e.workerId);
    const d = dayOf(e.at);
    if (!w.days.has(d)) w.days.set(d, []);
    w.days.get(d).push(e);
  }

  const workers = [];
  let grandMinutes = 0, grandDays = 0, grandShifts = 0;
  for (const [id, w] of byWorker) {
    const perDay = {};
    let totalMinutes = 0, daysPresent = 0, totalShifts = 0;
    for (const d of days) {
      const evs = w.days.get(d);
      if (!evs || !evs.length) continue;
      const s = shiftsFor(evs);
      perDay[d] = { minutes: s.minutes, firstIn: s.firstIn ? hhmm(s.firstIn) : null, lastOut: s.lastOut ? hhmm(s.lastOut) : null, shifts: s.shifts, shiftLabels: s.labels, open: s.open, autoOut: s.autoOut ? hhmm(s.autoOut) : null };
      totalMinutes += s.minutes;
      totalShifts += s.shifts;
      daysPresent += 1;
    }
    if (daysPresent === 0) continue;
    workers.push({ id, name: w.name, jobTitle: w.jobTitle, phone: w.phone, site: w.site, dailyWage: w.dailyWage, perDay, totalMinutes, daysPresent, totalShifts });
    grandMinutes += totalMinutes;
    grandDays += daysPresent;
    grandShifts += totalShifts;
  }
  workers.sort((a, b) => a.name.localeCompare(b.name));

  const payload = { period, from, to, days, workers, totals: { minutes: grandMinutes, workerDays: grandDays, shifts: grandShifts, workers: workers.length } };

  if (csv) {
    const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const hrs = (m) => (m / 60).toFixed(2);
    const pay = (shifts, rate) => (rate == null ? "" : (shifts * Number(rate)).toFixed(2));
    const shiftNames = (labels) => (labels || []).map((l) => (l === "NIGHT" ? "Night" : "Day")).join(" + ");
    const rows = [];
    if (period === "day") {
      rows.push(["Date", "Worker", "Phone", "Job title", "Site", "First in", "Last out", "Shift(s)", "Shifts", "Hours", "Rate/shift", "Pay"]);
      for (const w of workers) { const d = w.perDay[from] || {}; const sh = d.shifts || 0; rows.push([from, w.name, w.phone || "", w.jobTitle || "", w.site || "", d.firstIn || "", d.lastOut || "", shiftNames(d.shiftLabels), sh, hrs(w.totalMinutes), w.dailyWage == null ? "" : w.dailyWage, pay(sh, w.dailyWage)]); }
    } else {
      rows.push(["Worker", "Phone", "Job title", "Site", ...days, "Shifts", "Total hours", "Rate/shift", "Pay"]);
      for (const w of workers) rows.push([w.name, w.phone || "", w.jobTitle || "", w.site || "", ...days.map((d) => (w.perDay[d] ? hrs(w.perDay[d].minutes) : "")), w.totalShifts, hrs(w.totalMinutes), w.dailyWage == null ? "" : w.dailyWage, pay(w.totalShifts, w.dailyWage)]);
    }
    const grandPay = workers.reduce((s, w) => s + (w.dailyWage == null ? 0 : (period === "day" ? (w.perDay[from]?.shifts || 0) : w.totalShifts) * Number(w.dailyWage)), 0);
    rows.push([]);
    rows.push(["", "", "", "Totals", ...(period === "day" ? [] : days.map(() => "")), grandShifts, hrs(grandMinutes), "", grandPay.toFixed(2)]);
    const body = rows.map((r) => r.map(esc).join(",")).join("\n");
    return new Response(body, {
      status: 200,
      headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="clocking-${period}-${from}.csv"`, "Cache-Control": "no-store" },
    });
  }

  return Response.json(payload);
}
