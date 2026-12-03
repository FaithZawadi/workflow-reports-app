import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { canApproveShift } from "@/lib/roles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/attendance/approvals — shifts held for Managing Director approval
// (a short shift, or a second/double shift in a day). MD / admin only.
export async function GET() {
  let user;
  try {
    user = await requireUser();
    if (!canApproveShift(user)) return Response.json({ error: "Only the Managing Director can view shift approvals." }, { status: 403 });
  } catch (res) {
    return res;
  }

  const rows = await prisma.clockEvent.findMany({
    where: { type: "IN", approvalStatus: "PENDING" },
    orderBy: { at: "desc" },
    take: 500,
    select: {
      id: true, at: true, shift: true, approvalReason: true, site: true, byManagerName: true,
      // For a FACE case, the MD compares the face captured at clock-in against the
      // worker's registered face.
      selfie: true, matchScore: true,
      worker: { select: { name: true, jobTitle: true, phone: true, siteName: true, dailyWage: true, photo: true } },
    },
  });

  const out = rows.map((e) => ({
    id: e.id,
    at: e.at,
    shift: e.shift,
    reason: e.approvalReason,
    site: e.site || e.worker?.siteName || null,
    byManagerName: e.byManagerName,
    workerName: e.worker?.name || "—",
    jobTitle: e.worker?.jobTitle || null,
    phone: e.worker?.phone || null,
    rate: e.worker?.dailyWage ?? null,
    // Face evidence (only used by the UI for a FACE reason).
    selfie: e.approvalReason === "FACE" ? e.selfie || null : null,
    registeredFace: e.approvalReason === "FACE" ? e.worker?.photo || null : null,
    matchScore: e.matchScore ?? null,
  }));
  return Response.json({ pending: out, count: out.length });
}

// POST /api/attendance/approvals { id, decision: "APPROVE" | "REJECT" }
export async function POST(req) {
  let user;
  try {
    user = await requireUser();
    if (!canApproveShift(user)) return Response.json({ error: "Only the Managing Director can approve shifts." }, { status: 403 });
  } catch (res) {
    return res;
  }

  const body = await req.json().catch(() => ({}));
  const id = String(body.id || "").trim();
  const decision = String(body.decision || "").toUpperCase();
  if (!id) return Response.json({ error: "Missing shift id." }, { status: 400 });
  if (decision !== "APPROVE" && decision !== "REJECT") return Response.json({ error: "Decision must be APPROVE or REJECT." }, { status: 400 });

  const ev = await prisma.clockEvent.findUnique({ where: { id }, select: { id: true, type: true, approvalStatus: true } });
  if (!ev || ev.type !== "IN" || !ev.approvalStatus) return Response.json({ error: "That shift is not awaiting approval." }, { status: 404 });

  const updated = await prisma.clockEvent.update({
    where: { id },
    data: {
      approvalStatus: decision === "APPROVE" ? "APPROVED" : "REJECTED",
      approvedById: user.sub || null,
      approvedByName: user.name || null,
      approvedAt: new Date(),
    },
    select: { approvalStatus: true },
  });

  return Response.json({ ok: true, status: updated.approvalStatus });
}
