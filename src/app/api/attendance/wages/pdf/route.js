import React from "react";
import { renderToBuffer } from "@react-pdf/renderer";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { canManageAttendance } from "@/lib/roles";
import { eventWorkerFilter } from "@/lib/attendanceScope";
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
  const wf = eventWorkerFilter(user, registeredBy);
  if (wf) where.worker = wf;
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
    if (days === 0) continue;
    const pay = w.rate == null ? null : units * Number(w.rate);
    rows.push({ workerName: w.workerName, jobTitle: w.jobTitle, phone: w.phone, site: w.site, days, units, full, half, pending, rate: w.rate, pay });
    totDays += days;
    totUnits += units;
    totPending += pending;
    if (pay == null) unset += 1; else totPay += pay;
  }
  rows.sort((a, b) => a.workerName.localeCompare(b.workerName));

  const rangeLabel = from || to ? `${from ? fmtD(from) : "start"} – ${to ? fmtD(to) : "today"}` : "All time";
  const filterParts = [];
  if (site) filterParts.push(`Site: ${site}`);
  const filterLabel = filterParts.join(" · ");

  await syncCompany();
  const buffer = await renderToBuffer(
    React.createElement(AttendanceWagesDocument, {
      rows,
      totals: { days: totDays, units: totUnits, pending: totPending, pay: totPay, unset },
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
