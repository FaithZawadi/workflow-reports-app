import React from "react";
import { renderToBuffer } from "@react-pdf/renderer";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { canManageAttendance } from "@/lib/roles";
import { eventWorkerFilter, workerWhere } from "@/lib/attendanceScope";
import { shiftsFor, groupByShiftDay } from "@/lib/attendanceShifts";
import { AttendanceWagesDocument } from "@/pdf/AttendanceWagesDocument";
import { logoDataUrl } from "@/lib/logo";
import { syncCompany } from "@/lib/settings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const EAT = "+03:00";
const addDays = (iso, n) => { const d = new Date(iso + "T00:00:00" + EAT); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const fmtD = (iso) => { try { return new Date(iso + "T12:00:00").toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }); } catch { return iso; } };

// GET /api/attendance/wages/pdf?from=&to=&site=&registeredBy=
// Accumulated wages as a branded PDF: one line per casual, every day and shift
// over the period summed, paid per shift.
export async function GET(req) {
  let user;
  try {
    user = await requireUser();
    if (!canManageAttendance(user)) return Response.json({ error: "Only a manager can view wages." }, { status: 403 });
  } catch (res) {
    return res;
  }

  const sp = new URL(req.url).searchParams;
  const site = (sp.get("site") || "").trim();
  const from = (sp.get("from") || "").trim();
  const to = (sp.get("to") || "").trim();
  const registeredBy = sp.get("registeredBy") || undefined;

  const workerId = (sp.get("workerId") || "").trim();
  const where = {};
  if (site) where.site = site;
  if (workerId) where.workerId = workerId;
  // The hours-based wages section covers CASUAL workers only — extra workers are
  // paid a set wage per day and get their own section below.
  const wf = eventWorkerFilter(user, registeredBy);
  where.worker = { kind: "CASUAL", ...(wf || {}) };
  // Fetch one day either side so a cross-midnight night shift is read whole;
  // shifts are attributed to their clock-in day and only in-range days counted.
  if (from || to) {
    where.at = {};
    if (from) where.at.gte = new Date(addDays(from, -1) + "T00:00:00" + EAT);
    if (to) where.at.lte = new Date(addDays(to, 1) + "T23:59:59.999" + EAT);
  }

  const events = await prisma.clockEvent.findMany({
    where,
    orderBy: { at: "asc" },
    take: 50000,
    select: { workerId: true, type: true, site: true, at: true, shift: true, approvalStatus: true, approvalReason: true, worker: { select: { name: true, jobTitle: true, phone: true, siteName: true, dailyWage: true } } },
  });

  // Manual shift adjustments in range (remove/add payable shifts), summed per
  // worker and added to their clocked units below.
  const adjWhere = { worker: { kind: "CASUAL", ...(wf || {}) } };
  if (workerId) adjWhere.workerId = workerId;
  if (from || to) { adjWhere.day = {}; if (from) adjWhere.day.gte = from; if (to) adjWhere.day.lte = to; }
  const adjItems = await prisma.wageAdjustment.findMany({
    where: adjWhere,
    include: { worker: { select: { name: true, jobTitle: true, phone: true, siteName: true, dailyWage: true } } },
  });
  const adjByWorker = new Map();
  for (const a of adjItems) {
    const cur = adjByWorker.get(a.workerId) || { delta: 0, worker: a.worker };
    cur.delta += a.deltaUnits;
    adjByWorker.set(a.workerId, cur);
  }

  // Group events by worker, then attribute them to shift-days (a night shift
  // that crosses midnight stays whole on its clock-in day). Only days inside the
  // requested range are counted.
  const inRange = (d) => (!from || d >= from) && (!to || d <= to);
  const byWorker = new Map();
  const evsByWorker = new Map();
  for (const e of events) {
    if (!byWorker.has(e.workerId)) {
      byWorker.set(e.workerId, {
        workerName: e.worker?.name || "—",
        jobTitle: e.worker?.jobTitle || null,
        phone: e.worker?.phone || null,
        site: e.worker?.siteName || e.site || null,
        rate: e.worker?.dailyWage ?? null,
      });
      evsByWorker.set(e.workerId, []);
    }
    evsByWorker.get(e.workerId).push(e);
  }

  const rows = [];
  let totDays = 0, totUnits = 0, totPending = 0, totPay = 0, unset = 0;
  for (const [id, w] of byWorker) {
    let days = 0, units = 0, full = 0, half = 0, pending = 0;
    const dayMap = groupByShiftDay(evsByWorker.get(id));
    for (const [day, evs] of dayMap) {
      if (!inRange(day)) continue;
      const s = shiftsFor(evs);
      days += 1;
      units += s.units; full += s.full; half += s.half; pending += s.pending;
    }
    const adj = adjByWorker.get(id)?.delta || 0;
    if (days === 0 && adj === 0) continue;
    units = Math.max(0, units + adj);
    const pay = w.rate == null ? null : units * Number(w.rate);
    rows.push({ workerName: w.workerName, jobTitle: w.jobTitle, phone: w.phone, site: w.site, days, units, full, half, pending, rate: w.rate, pay });
    totDays += days;
    totUnits += units;
    totPending += pending;
    if (pay == null) unset += 1; else totPay += pay;
  }

  // Workers adjusted on a day with no clockings at all in range — emit a row so
  // the added shift is paid.
  for (const [id, a] of adjByWorker) {
    if (byWorker.has(id)) continue;
    const units = Math.max(0, a.delta);
    if (units === 0) continue;
    const rate = a.worker?.dailyWage ?? null;
    const pay = rate == null ? null : units * Number(rate);
    rows.push({ workerName: a.worker?.name || "—", jobTitle: a.worker?.jobTitle || null, phone: a.worker?.phone || null, site: a.worker?.siteName || null, days: 0, units, full: 0, half: 0, pending: 0, rate, pay });
    totUnits += units;
    if (pay == null) unset += 1; else totPay += pay;
  }
  rows.sort((a, b) => a.workerName.localeCompare(b.workerName));

  // Extra workers: set-wage-per-day payments over the same period, as their own
  // section (one line per worker: days, total earned, unpaid).
  const exWhere = { worker: workerWhere(user, registeredBy) };
  if (site) exWhere.site = site;
  if (workerId) exWhere.workerId = workerId;
  if (from || to) exWhere.date = { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) };
  const exPayments = await prisma.extraPayment.findMany({
    where: exWhere,
    select: { workerId: true, date: true, wage: true, paid: true, worker: { select: { name: true, siteName: true, extraReason: true } } },
  });
  const exMap = new Map();
  let exTotDays = 0, exTotPay = 0, exTotUnpaid = 0;
  for (const p of exPayments) {
    const m = exMap.get(p.workerId) || { workerName: p.worker?.name || "—", reason: p.worker?.extraReason || null, site: p.worker?.siteName || null, days: 0, total: 0, unpaid: 0 };
    m.days += 1; m.total += p.wage; if (!p.paid) m.unpaid += p.wage;
    exMap.set(p.workerId, m);
    exTotDays += 1; exTotPay += p.wage; if (!p.paid) exTotUnpaid += p.wage;
  }
  const extraRows = [...exMap.values()].sort((a, b) => a.workerName.localeCompare(b.workerName));

  const rangeLabel = from || to ? `${from ? fmtD(from) : "start"} – ${to ? fmtD(to) : "today"}` : "All time";
  const filterParts = [];
  if (site) filterParts.push(`Site: ${site}`);
  const filterLabel = filterParts.join(" · ");

  await syncCompany();
  const buffer = await renderToBuffer(
    React.createElement(AttendanceWagesDocument, {
      rows,
      totals: { days: totDays, units: totUnits, pending: totPending, pay: totPay, unset },
      extraRows,
      extraTotals: { days: exTotDays, pay: exTotPay, unpaid: exTotUnpaid },
      rangeLabel,
      filterLabel,
      generatedByName: user.name || user.email,
      logoSrc: logoDataUrl(),
    })
  );

  const fname = `accumulated-wages${from ? `-${from}` : ""}${to ? `_${to}` : ""}.pdf`;
  return new Response(buffer, {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${fname}"`,
      "Cache-Control": "no-store",
    },
  });
}
