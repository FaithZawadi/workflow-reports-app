import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { canManageAttendance } from "@/lib/roles";
import { eventWorkerFilter } from "@/lib/attendanceScope";
import { shiftsFor } from "@/lib/attendanceShifts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The calendar day (Africa/Nairobi) a clock event falls on, as YYYY-MM-DD.
const dayOf = (at) => new Date(at).toLocaleDateString("en-CA", { timeZone: "Africa/Nairobi" });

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
  const wf = eventWorkerFilter(user, sp.get("registeredBy") || undefined);
  if (wf) where.worker = wf;
  const from = sp.get("from");
  const to = sp.get("to");
  if (from || to) {
    where.at = {};
    if (from) where.at.gte = new Date(from + "T00:00:00");
    if (to) where.at.lte = new Date(to + "T23:59:59.999");
  }

  const events = await prisma.clockEvent.findMany({
    where,
    orderBy: { at: "asc" },
    take: 20000,
    select: { workerId: true, type: true, site: true, at: true, shift: true, approvalStatus: true, approvalReason: true, worker: { select: { name: true, jobTitle: true, phone: true, dailyWage: true } } },
  });

  // Group every clock event by worker + day, then count the shifts worked that
  // day (one IN→OUT pair = one shift). A casual is paid per shift, so a day's
  // pay = shifts worked × the worker's per-shift rate.
  const byDay = new Map(); // `${workerId}|${day}` -> { date, worker info, events: [] }
  for (const e of events) {
    const day = dayOf(e.at);
    const key = `${e.workerId}|${day}`;
    if (!byDay.has(key)) {
      byDay.set(key, {
        date: day,
        workerName: e.worker?.name || "—",
        jobTitle: e.worker?.jobTitle || null,
        phone: e.worker?.phone || null,
        site: e.site || null, // first site seen that day
        rate: e.worker?.dailyWage ?? null,
        events: [],
      });
    }
    byDay.get(key).events.push(e);
  }
  const rows = Array.from(byDay.values()).map((r) => {
    const s = shiftsFor(r.events);
    return {
      date: r.date,
      workerName: r.workerName,
      jobTitle: r.jobTitle,
      phone: r.phone,
      site: r.site,
      rate: r.rate,
      full: s.full,
      half: s.half,
      pending: s.pending,
      units: s.units, // payable units = full + ½·half
      pay: r.rate == null ? null : s.units * Number(r.rate),
    };
  }).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.workerName.localeCompare(b.workerName)));
  const total = rows.reduce((s, r) => s + (Number(r.pay) || 0), 0);
  const workerDays = rows.length;
  const totalUnits = rows.reduce((s, r) => s + r.units, 0);
  const totalPending = rows.reduce((s, r) => s + r.pending, 0);
  const unset = rows.filter((r) => r.rate == null).length;

  if (csv) {
    const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const out = [["Date", "Worker", "Phone", "Job title", "Site", "Full", "Half", "Pending", "Units", "Rate/shift", "Pay"]];
    for (const r of rows) out.push([r.date, r.workerName, r.phone || "", r.jobTitle || "", r.site || "", r.full, r.half, r.pending, r.units, r.rate == null ? "" : r.rate, r.pay == null ? "" : r.pay]);
    out.push([]);
    out.push(["", "", "", "", "", "", "", "Worker-days", workerDays, "", ""]);
    out.push(["", "", "", "", "", "", "", "Pending", totalPending, "", ""]);
    out.push(["", "", "", "", "", "", "", "Total units", totalUnits, "", ""]);
    out.push(["", "", "", "", "", "", "", "Total pay", "", "", total]);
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

  return Response.json({ rows, total, workerDays, totalUnits, totalPending, unset });
}
