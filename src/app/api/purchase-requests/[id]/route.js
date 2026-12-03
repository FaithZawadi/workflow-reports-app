import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { rolesOf, PR_CREATE_ROLES, PR_REVIEW_ROLES, canApprovePrStage } from "@/lib/roles";

export const dynamic = "force-dynamic";

const canCreate = (user) => rolesOf(user).some((r) => PR_CREATE_ROLES.includes(r));
const canReview = (user) => rolesOf(user).some((r) => PR_REVIEW_ROLES.includes(r));

// The three-stage approval chain: Head of Department -> Chief Finance Officer ->
// Managing Director. For each pending stage: the next status, the trail fields to
// stamp, and the stage's label. Legacy "PENDING" rows are treated as the HOD stage.
const STAGE_FLOW = {
  PENDING: { next: "PENDING_CFO", by: "hodApprovedByName", id: "hodApprovedById", at: "hodApprovedAt", label: "Head of Department" },
  PENDING_HOD: { next: "PENDING_CFO", by: "hodApprovedByName", id: "hodApprovedById", at: "hodApprovedAt", label: "Head of Department" },
  PENDING_CFO: { next: "PENDING_MD", by: "cfoApprovedByName", id: "cfoApprovedById", at: "cfoApprovedAt", label: "Chief Finance Officer" },
  PENDING_MD: { next: "APPROVED", by: "mdApprovedByName", id: "mdApprovedById", at: "mdApprovedAt", label: "Managing Director" },
};
const PENDING_STAGES = Object.keys(STAGE_FLOW);

export async function GET(_req, { params }) {
  let user;
  try {
    user = await requireUser();
  } catch (res) {
    return res;
  }
  if (!canCreate(user)) return Response.json({ error: "Not allowed." }, { status: 403 });
  const pr = await prisma.purchaseRequest.findUnique({ where: { id: params.id } });
  if (!pr) return Response.json({ error: "Request not found." }, { status: 404 });
  // Non-reviewers may only read their own.
  if (!canReview(user) && pr.requestedById !== user.sub) return Response.json({ error: "Not allowed." }, { status: 403 });
  return Response.json({ request: pr });
}

// PATCH — a manager approves/declines a pending request; the requester may
// cancel or edit their own while it is still pending.
export async function PATCH(req, { params }) {
  let user;
  try {
    user = await requireUser();
  } catch (res) {
    return res;
  }
  if (!canCreate(user)) return Response.json({ error: "Not allowed." }, { status: 403 });

  const pr = await prisma.purchaseRequest.findUnique({ where: { id: params.id } });
  if (!pr) return Response.json({ error: "Request not found." }, { status: 404 });

  const body = await req.json().catch(() => ({}));
  const action = body.action;
  const now = new Date();
  const mine = pr.requestedById && pr.requestedById === user.sub;
  const isAdmin = rolesOf(user).includes("ADMIN");

  // Submit a draft for review (creator or admin): DRAFT -> PENDING_HOD.
  if (action === "submit") {
    if (!mine && !isAdmin) return Response.json({ error: "Only the requester or an admin can submit this draft." }, { status: 403 });
    if (pr.status !== "DRAFT") return Response.json({ error: "Only a draft can be submitted." }, { status: 400 });
    const updated = await prisma.purchaseRequest.update({ where: { id: pr.id }, data: { status: "PENDING_HOD" } });
    await recordAudit({ actor: user, action: "UPDATE", entity: "PURCHASE_REQUEST", entityId: pr.number, summary: `Purchase request ${pr.number} submitted for approval by ${user.name}` });
    return Response.json({ ok: true, status: updated.status });
  }

  // Approve the current stage, moving it up the chain HOD -> CFO -> MD.
  if (action === "approve") {
    const flow = STAGE_FLOW[pr.status];
    if (!flow) return Response.json({ error: "This request isn't awaiting approval." }, { status: 400 });
    if (!canApprovePrStage(pr.status, user)) return Response.json({ error: `Only the ${flow.label} can approve this stage.` }, { status: 403 });
    const data = { [flow.by]: user.name, [flow.id]: user.sub || null, [flow.at]: now, status: flow.next };
    if (flow.next === "APPROVED") { data.reviewedByName = user.name; data.reviewedById = user.sub || null; data.reviewedAt = now; }
    const updated = await prisma.purchaseRequest.update({ where: { id: pr.id }, data });
    await recordAudit({ actor: user, action: "APPROVE", entity: "PURCHASE_REQUEST", entityId: pr.number, summary: `Purchase request ${pr.number} approved by ${user.name} (${flow.label})${flow.next === "APPROVED" ? " — fully approved" : ""}` });
    return Response.json({ ok: true, status: updated.status });
  }

  // Decline at any stage -> DECLINED (needs a reason).
  if (action === "decline") {
    const flow = STAGE_FLOW[pr.status];
    if (!flow) return Response.json({ error: "This request isn't awaiting approval." }, { status: 400 });
    if (!canApprovePrStage(pr.status, user)) return Response.json({ error: `Only the ${flow.label} can act on this stage.` }, { status: 403 });
    const comment = String(body.comment || "").trim();
    if (!comment) return Response.json({ error: "A reason is required to decline." }, { status: 400 });
    const updated = await prisma.purchaseRequest.update({
      where: { id: pr.id },
      data: { status: "DECLINED", reviewedByName: user.name, reviewedById: user.sub || null, reviewedAt: now, reviewComment: comment },
    });
    await recordAudit({ actor: user, action: "REJECT", entity: "PURCHASE_REQUEST", entityId: pr.number, summary: `Purchase request ${pr.number} declined by ${user.name} (${flow.label}) — "${comment}"` });
    return Response.json({ ok: true, status: updated.status });
  }

  if (action === "cancel") {
    if (!mine && !canReview(user)) return Response.json({ error: "Only the requester can cancel this." }, { status: 403 });
    if (![...PENDING_STAGES, "APPROVED"].includes(pr.status)) return Response.json({ error: "This request can no longer be cancelled." }, { status: 400 });
    const updated = await prisma.purchaseRequest.update({ where: { id: pr.id }, data: { status: "CANCELLED" } });
    await recordAudit({ actor: user, action: "UPDATE", entity: "PURCHASE_REQUEST", entityId: pr.number, summary: `Purchase request ${pr.number} cancelled by ${user.name}` });
    return Response.json({ ok: true, status: updated.status });
  }

  // Edit — the requester (while a draft or pending) or an admin (at any time).
  if (!mine && !isAdmin) return Response.json({ error: "Only the requester or an admin can edit this." }, { status: 403 });
  if (!isAdmin && !["DRAFT", ...PENDING_STAGES].includes(pr.status)) return Response.json({ error: "A fully-reviewed request can't be edited." }, { status: 400 });
  const data = {};
  for (const k of ["title", "justification", "suggestedSupplier", "projectName", "projectNumber", "storeName", "checkedByName", "paymentMode", "paymentTerms", "payeeName", "paymentAccount"]) if (body[k] !== undefined) data[k] = String(body[k] || "").trim() || null;
  if (body.requiredBy !== undefined) {
    const d = body.requiredBy ? new Date(body.requiredBy) : null;
    data.requiredBy = d && !isNaN(d) ? d : null;
  }
  if (body.items !== undefined) {
    const items = (Array.isArray(body.items) ? body.items : [])
      .map((it) => ({ description: String(it.description || "").trim(), qty: Number(it.qty) || 0, unit: String(it.unit || "EA").trim() || "EA", estUnitPrice: Number(it.estUnitPrice) || 0 }))
      .filter((it) => it.description);
    data.items = items;
    data.estTotal = Math.round(items.reduce((s, it) => s + it.qty * it.estUnitPrice, 0) * 100) / 100;
  }
  if (Object.keys(data).length === 0) return Response.json({ error: "Nothing to update." }, { status: 400 });
  const updated = await prisma.purchaseRequest.update({ where: { id: pr.id }, data });
  await recordAudit({ actor: user, action: "UPDATE", entity: "PURCHASE_REQUEST", entityId: pr.number, summary: `Purchase request ${pr.number} edited by ${user.name}` });
  return Response.json({ ok: true, status: updated.status });
}
