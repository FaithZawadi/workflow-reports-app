import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { canManageAttendance, canApproveExtraWage } from "@/lib/roles";
import { workerWhere } from "@/lib/attendanceScope";
import { recordAudit } from "@/lib/audit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const money = (v) => {
  if (v === undefined || v === null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
};

// GET /api/attendance/extra/wage?pending=1 — PENDING wage-change requests (for the
// Overall PM to approve). GET ?workerId= — the pending change for one worker.
export async function GET(req) {
  let user;
  try {
    user = await requireUser();
    if (!canManageAttendance(user)) return Response.json({ error: "Not allowed." }, { status: 403 });
  } catch (res) { return res; }

  const sp = new URL(req.url).searchParams;
  const workerId = sp.get("workerId") || "";

  const where = { status: "PENDING" };
  if (workerId) where.workerId = workerId;

  const rows = await prisma.extraWageChange.findMany({
    where,
    orderBy: { createdAt: "asc" },
    select: {
      id: true, workerId: true, oldWage: true, newWage: true, reason: true,
      requestedByName: true, createdAt: true,
      worker: { select: { name: true, siteName: true, extraReason: true } },
    },
  });

  return Response.json({
    canApprove: canApproveExtraWage(user),
    rows: rows.map((r) => ({
      id: r.id, workerId: r.workerId, workerName: r.worker?.name || "—",
      site: r.worker?.siteName || null, reason: r.reason, workerReason: r.worker?.extraReason || null,
      oldWage: r.oldWage, newWage: r.newWage, requestedByName: r.requestedByName, createdAt: r.createdAt,
    })),
  });
}

// POST /api/attendance/extra/wage — request a wage change for an extra worker.
// Body: { workerId, newWage, reason? }. Held PENDING until the Overall PM approves.
export async function POST(req) {
  let user;
  try {
    user = await requireUser();
    if (!canManageAttendance(user)) return Response.json({ error: "Only a manager can request a wage change." }, { status: 403 });
  } catch (res) { return res; }

  const body = await req.json().catch(() => ({}));
  const workerId = String(body.workerId || "").trim();
  const newWage = money(body.newWage);
  const reason = String(body.reason || "").trim().slice(0, 200) || null;
  if (!workerId) return Response.json({ error: "Pick a worker." }, { status: 400 });
  if (newWage == null) return Response.json({ error: "Enter the new wage." }, { status: 400 });

  const worker = await prisma.worker.findFirst({
    where: { id: workerId, kind: "EXTRA", ...workerWhere(user) },
    select: { id: true, name: true, extraWage: true },
  });
  if (!worker) return Response.json({ error: "Extra worker not found." }, { status: 404 });
  if (worker.extraWage != null && Math.abs(worker.extraWage - newWage) < 0.005) {
    return Response.json({ error: "That is already this worker's wage." }, { status: 400 });
  }

  const existing = await prisma.extraWageChange.findFirst({ where: { workerId, status: "PENDING" }, select: { id: true } });
  if (existing) return Response.json({ error: "A wage change for this worker is already awaiting approval." }, { status: 409 });

  const change = await prisma.extraWageChange.create({
    data: {
      workerId, oldWage: worker.extraWage ?? null, newWage, reason,
      requestedById: user.sub || null, requestedByName: user.name || null,
    },
  });

  await recordAudit({
    actor: user, action: "CREATE", entity: "EXTRA_WAGE_CHANGE", entityId: change.id,
    summary: `${user.name} requested wage change for "${worker.name}" ${worker.extraWage ?? "—"} → ${newWage} (awaiting Overall PM approval)`,
  });

  return Response.json({ ok: true, id: change.id });
}

// PATCH /api/attendance/extra/wage — approve or reject a pending wage change.
// Body: { id, action: "approve" | "reject" }. Only the Overall PM (or admin).
export async function PATCH(req) {
  let user;
  try {
    user = await requireUser();
    if (!canApproveExtraWage(user)) return Response.json({ error: "Only the Overall Project Manager can approve wage changes." }, { status: 403 });
  } catch (res) { return res; }

  const body = await req.json().catch(() => ({}));
  const id = String(body.id || "").trim();
  const action = body.action === "reject" ? "reject" : body.action === "approve" ? "approve" : null;
  if (!id || !action) return Response.json({ error: "Pick a request and an action." }, { status: 400 });

  const change = await prisma.extraWageChange.findUnique({
    where: { id },
    select: { id: true, workerId: true, newWage: true, oldWage: true, status: true, worker: { select: { name: true } } },
  });
  if (!change) return Response.json({ error: "Request not found." }, { status: 404 });
  if (change.status !== "PENDING") return Response.json({ error: "This request has already been decided." }, { status: 409 });

  if (action === "approve") {
    // Apply the new wage and close the request atomically.
    await prisma.$transaction([
      prisma.worker.update({ where: { id: change.workerId }, data: { extraWage: change.newWage } }),
      prisma.extraWageChange.update({
        where: { id: change.id },
        data: { status: "APPROVED", approvedById: user.sub || null, approvedByName: user.name || null, approvedAt: new Date() },
      }),
    ]);
  } else {
    await prisma.extraWageChange.update({
      where: { id: change.id },
      data: { status: "REJECTED", approvedById: user.sub || null, approvedByName: user.name || null, approvedAt: new Date() },
    });
  }

  await recordAudit({
    actor: user, action: "UPDATE", entity: "EXTRA_WAGE_CHANGE", entityId: change.id,
    summary: `${user.name} ${action === "approve" ? "APPROVED" : "REJECTED"} wage change for "${change.worker?.name || change.workerId}" ${change.oldWage ?? "—"} → ${change.newWage}`,
  });

  return Response.json({ ok: true, status: action === "approve" ? "APPROVED" : "REJECTED" });
}
