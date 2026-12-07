import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { canManageAttendance } from "@/lib/roles";
import { workerWhere } from "@/lib/attendanceScope";
import { recordAudit } from "@/lib/audit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function requireManager() {
  const user = await requireUser();
  if (!canManageAttendance(user)) throw Response.json({ error: "Only a manager can manage attendance." }, { status: 403 });
  return user;
}

// GET /api/attendance/extra/payments — extra-worker payments, filterable by date
// range, site, worker and paid status. Returns the rows plus totals and per-site
// / per-worker breakdowns for the extra-payments report.
export async function GET(req) {
  let user;
  try { user = await requireManager(); } catch (res) { return res; }

  const sp = new URL(req.url).searchParams;
  const from = (sp.get("from") || "").slice(0, 10) || null;
  const to = (sp.get("to") || "").slice(0, 10) || null;
  const site = sp.get("site") || "";
  const workerId = sp.get("workerId") || "";
  const paidParam = sp.get("paid"); // "yes" | "no" | null
  const registeredBy = sp.get("registeredBy") || undefined;

  const where = { worker: workerWhere(user, registeredBy) };
  if (from || to) where.date = { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) };
  if (site) where.site = site;
  if (workerId) where.workerId = workerId;
  if (paidParam === "yes") where.paid = true;
  else if (paidParam === "no") where.paid = false;

  const rows = await prisma.extraPayment.findMany({
    where,
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    select: {
      id: true, workerId: true, date: true, wage: true, site: true, timing: true,
      paid: true, paidAt: true, paidByName: true,
      worker: { select: { name: true, phone: true, extraReason: true } },
    },
  });

  const out = rows.map((r) => ({
    id: r.id,
    workerId: r.workerId,
    workerName: r.worker?.name || "—",
    phone: r.worker?.phone || null,
    reason: r.worker?.extraReason || null,
    date: r.date,
    wage: r.wage,
    site: r.site,
    timing: r.timing,
    paid: r.paid,
    paidAt: r.paidAt,
    paidByName: r.paidByName,
  }));

  // Totals + breakdowns.
  let total = 0, paidTotal = 0, unpaidTotal = 0, paidCount = 0, unpaidCount = 0;
  const bySiteMap = new Map();
  const byWorkerMap = new Map();
  for (const r of out) {
    total += r.wage;
    if (r.paid) { paidTotal += r.wage; paidCount++; } else { unpaidTotal += r.wage; unpaidCount++; }
    const sk = r.site || "— no site —";
    const s = bySiteMap.get(sk) || { site: sk, count: 0, total: 0, unpaid: 0 };
    s.count++; s.total += r.wage; if (!r.paid) s.unpaid += r.wage; bySiteMap.set(sk, s);
    const wk = r.workerId;
    const w = byWorkerMap.get(wk) || { workerId: wk, workerName: r.workerName, count: 0, total: 0, unpaid: 0 };
    w.count++; w.total += r.wage; if (!r.paid) w.unpaid += r.wage; byWorkerMap.set(wk, w);
  }

  if (sp.get("format") === "csv") {
    const TIMING = { IMMEDIATE: "Immediate", WEEKLY: "Weekly", MONTHLY: "Monthly", END_OF_JOB: "End of job" };
    const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const head = ["Worker", "Phone", "Reason", "Date", "Site", "Timing", "Wage", "Paid", "Paid at", "Paid by"];
    const lines = [head.map(esc).join(",")];
    for (const r of out) {
      lines.push([r.workerName, r.phone || "", r.reason || "", r.date, r.site || "", TIMING[r.timing] || "", r.wage, r.paid ? "Yes" : "No", r.paidAt ? new Date(r.paidAt).toISOString() : "", r.paidByName || ""].map(esc).join(","));
    }
    return new Response("﻿" + lines.join("\r\n"), {
      headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="extra-payments.csv"` },
    });
  }

  return Response.json({
    rows: out,
    totals: { count: out.length, total, paidTotal, unpaidTotal, paidCount, unpaidCount },
    bySite: [...bySiteMap.values()].sort((a, b) => b.total - a.total),
    byWorker: [...byWorkerMap.values()].sort((a, b) => b.total - a.total),
  });
}

// POST /api/attendance/extra/payments — mark payments paid or unpaid.
// Body: { ids: string[], paid: boolean }.
export async function POST(req) {
  let user;
  try { user = await requireManager(); } catch (res) { return res; }

  const body = await req.json().catch(() => ({}));
  const ids = Array.isArray(body.ids) ? body.ids.filter((x) => typeof x === "string").slice(0, 500) : [];
  const paid = body.paid !== false; // default true
  if (!ids.length) return Response.json({ error: "No payments selected." }, { status: 400 });

  // Only touch payments for workers this manager may see.
  const scoped = await prisma.extraPayment.findMany({
    where: { id: { in: ids }, worker: workerWhere(user) },
    select: { id: true },
  });
  const okIds = scoped.map((r) => r.id);
  if (!okIds.length) return Response.json({ error: "Those payments weren't found." }, { status: 404 });

  const r = await prisma.extraPayment.updateMany({
    where: { id: { in: okIds } },
    data: paid
      ? { paid: true, paidAt: new Date(), paidById: user.sub || null, paidByName: user.name || null }
      : { paid: false, paidAt: null, paidById: null, paidByName: null },
  });

  await recordAudit({
    actor: user, action: "UPDATE", entity: "EXTRA_PAYMENT", entityId: null,
    summary: `${user.name} marked ${r.count} extra payment${r.count === 1 ? "" : "s"} ${paid ? "PAID" : "unpaid"}`,
  });

  return Response.json({ ok: true, updated: r.count, paid });
}
