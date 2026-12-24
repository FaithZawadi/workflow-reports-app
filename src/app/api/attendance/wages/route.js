import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { canManageAttendance, rolesOf } from "@/lib/roles";
import { eventWorkerFilter } from "@/lib/attendanceScope";
import { shiftsFor, groupByShiftDay } from "@/lib/attendanceShifts";
import { ADJUST_FLOOR } from "./adjust/route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Kenya is UTC+3 with no DST, so day boundaries are a fixed offset.
const EAT = "+03:00";
const addDays = (iso, n) => { const d = new Date(iso + "T00:00:00" + EAT); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

// GET /api/attendance/wages?from=YYYY-MM-DD&to=YYYY-MM-DD&site=...  ?format=csv
// The daily-wages report: one row per worker per day they were present (had any
// clock event that day), earning that worker's current daily wage. Lets a
// manager see what each worker is owed for each day worked.
export async function GET(req) {
  let user;
  try {
    user = await requireUser();
    if (!canManageAttendance(user)) return Response.json({ error: "Only a manager can view wages." }, { status: 403 });
  } catch (res) {
    return res;
  }

  const sp = new URL(req.url).searchParams;
  const csv = sp.get("format") === "csv";
  const where = {};
  const site = sp.get("site");
  if (site) where.site = site;
  const workerId = (sp.get("workerId") || "").trim();
  if (workerId) where.workerId = workerId;
  // Each manager sees only the workers they registered; admins see all and may
  // narrow to one registrar via ?registeredBy=<userId>.
  // Hours-based daily wages covers CASUAL workers only; extra workers (set wage
  // per day) are reported under Extra workers.
  const wf = eventWorkerFilter(user, sp.get("registeredBy") || undefined);
  where.worker = { kind: "CASUAL", ...(wf || {}) };
  const from = sp.get("from");
  const to = sp.get("to");
  // Fetch one day either side (in EAT) so a night shift that crosses midnight is
  // read whole; shifts are attributed to their clock-in day and only in-range
  // days are emitted below.
  if (from || to) {
    where.at = {};
    if (from) where.at.gte = new Date(addDays(from, -1) + "T00:00:00" + EAT);
    if (to) where.at.lte = new Date(addDays(to, 1) + "T23:59:59.999" + EAT);
  }

  const events = await prisma.clockEvent.findMany({
    where,
    orderBy: { at: "asc" },
    take: 20000,
    select: { workerId: true, type: true, site: true, at: true, shift: true, approvalStatus: true, approvalReason: true, worker: { select: { name: true, jobTitle: true, phone: true, dailyWage: true, wagesPaidThrough: true } } },
  });

  // Collect each worker's events, then attribute them to shift-days (one
  // IN→OUT window = one shift; a night shift that crosses midnight stays on its
  // clock-in day). A casual is paid per shift, so a day's pay = payable units ×
  // the worker's per-shift rate. Only days inside the requested range are kept.
  const inRange = (d) => (!from || d >= from) && (!to || d <= to);
  const metaByWorker = new Map();
  const evsByWorker = new Map();
  for (const e of events) {
    if (!metaByWorker.has(e.workerId)) {
      metaByWorker.set(e.workerId, { workerName: e.worker?.name || "—", jobTitle: e.worker?.jobTitle || null, phone: e.worker?.phone || null, rate: e.worker?.dailyWage ?? null, paidThrough: e.worker?.wagesPaidThrough || null });
      evsByWorker.set(e.workerId, []);
    }
    evsByWorker.get(e.workerId).push(e);
  }
  const rows = [];
  for (const [id, meta] of metaByWorker) {
    const dayMap = groupByShiftDay(evsByWorker.get(id));
    for (const [day, evs] of dayMap) {
      if (!inRange(day)) continue;
      const s = shiftsFor(evs);
      // Paid when the admin has marked this worker's wages paid through a date on
      // or after this shift-day.
      const paid = !!meta.paidThrough && day <= meta.paidThrough;
      rows.push({
        workerId: id,
        date: day,
        workerName: meta.workerName,
        jobTitle: meta.jobTitle,
        phone: meta.phone,
        site: evs[0]?.site || null, // first site seen on the shift
        rate: meta.rate,
        full: s.full,
        half: s.half,
        pending: s.pending,
        clockedUnits: s.units, // units from clockings, before manual adjustments
        adjUnits: 0,
        adjustments: [],
        units: s.units, // payable units (recomputed below with adjustments)
        pay: meta.rate == null ? null : s.units * Number(meta.rate),
        paid,
      });
    }
  }

  // Manual shift adjustments (remove a shift that shouldn't be paid, or add one
  // worked but not clocked). Merge them onto the matching worker-day row, adding
  // a row where a worker was adjusted on a day with no clockings. Payable units
  // never drop below zero.
  const adjWhere = { worker: { kind: "CASUAL", ...(wf || {}) } };
  if (workerId) adjWhere.workerId = workerId;
  if (from || to) { adjWhere.day = {}; if (from) adjWhere.day.gte = from; if (to) adjWhere.day.lte = to; }
  const adjItems = await prisma.wageAdjustment.findMany({
    where: adjWhere,
    orderBy: { createdAt: "asc" },
    include: { worker: { select: { name: true, jobTitle: true, phone: true, dailyWage: true, wagesPaidThrough: true } } },
  });
  const rowByKey = new Map(rows.map((r) => [`${r.workerId}|${r.date}`, r]));
  for (const a of adjItems) {
    const key = `${a.workerId}|${a.day}`;
    let r = rowByKey.get(key);
    if (!r) {
      const m = a.worker || {};
      r = {
        workerId: a.workerId, date: a.day, workerName: m.name || "—", jobTitle: m.jobTitle || null,
        phone: m.phone || null, site: null, rate: m.dailyWage ?? null, full: 0, half: 0, pending: 0,
        clockedUnits: 0, adjUnits: 0, adjustments: [], units: 0, pay: m.dailyWage == null ? null : 0,
        paid: !!m.wagesPaidThrough && a.day <= m.wagesPaidThrough,
      };
      rows.push(r);
      rowByKey.set(key, r);
    }
    r.adjUnits += a.deltaUnits;
    r.adjustments.push({ id: a.id, deltaUnits: a.deltaUnits, reason: a.reason, byName: a.byName });
  }
  for (const r of rows) {
    r.units = Math.max(0, (r.clockedUnits || 0) + (r.adjUnits || 0));
    r.pay = r.rate == null ? null : r.units * Number(r.rate);
  }

  rows.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.workerName.localeCompare(b.workerName)));
  const total = rows.reduce((s, r) => s + (Number(r.pay) || 0), 0);
  const paidTotal = rows.reduce((s, r) => s + (r.paid ? Number(r.pay) || 0 : 0), 0);
  const unpaidTotal = rows.reduce((s, r) => s + (!r.paid ? Number(r.pay) || 0 : 0), 0);
  const workerDays = rows.length;
  const totalUnits = rows.reduce((s, r) => s + r.units, 0);
  const totalPending = rows.reduce((s, r) => s + r.pending, 0);
  const unset = rows.filter((r) => r.rate == null).length;
  const canSetPaid = rolesOf(user).includes("ADMIN");

  if (csv) {
    const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const out = [["Date", "Worker", "Phone", "Job title", "Site", "Full", "Half", "Pending", "Units", "Rate/shift", "Pay", "Paid"]];
    for (const r of rows) out.push([r.date, r.workerName, r.phone || "", r.jobTitle || "", r.site || "", r.full, r.half, r.pending, r.units, r.rate == null ? "" : r.rate, r.pay == null ? "" : r.pay, r.paid ? "Yes" : "No"]);
    out.push([]);
    out.push(["", "", "", "", "", "", "", "Worker-days", workerDays, "", "", ""]);
    out.push(["", "", "", "", "", "", "", "Pending", totalPending, "", "", ""]);
    out.push(["", "", "", "", "", "", "", "Total units", totalUnits, "", "", ""]);
    out.push(["", "", "", "", "", "", "", "Total pay", "", "", total, ""]);
    out.push(["", "", "", "", "", "", "", "Paid", "", "", paidTotal, ""]);
    out.push(["", "", "", "", "", "", "", "Unpaid", "", "", unpaidTotal, ""]);
    const body = out.map((r) => r.map(esc).join(",")).join("\n");
    return new Response(body, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="daily-wages.csv"`,
        "Cache-Control": "no-store",
      },
    });
  }

  const todayNairobi = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Nairobi" }).format(new Date());
  return Response.json({ rows, total, paidTotal, unpaidTotal, workerDays, totalUnits, totalPending, unset, canSetPaid, adjustFloor: ADJUST_FLOOR || todayNairobi, today: todayNairobi });
}
