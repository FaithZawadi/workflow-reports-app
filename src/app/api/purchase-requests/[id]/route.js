import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { rolesOf, PR_CREATE_ROLES, PR_REVIEW_ROLES, canApproveDocStage, canTechApprovePr } from "@/lib/roles";

export const dynamic = "force-dynamic";

const canCreate = (user) => rolesOf(user).some((r) => PR_CREATE_ROLES.includes(r));
const canReview = (user) => rolesOf(user).some((r) => PR_REVIEW_ROLES.includes(r));

// Approval flow per document type. The status values are shared; the role and
// label acting on each stage differ. For each pending stage: the next status, the
// trail fields to stamp, and the stage's label.
// PR: Overall Project Manager -> Procurement Manager -> Managing Director.
const PR_FLOW = {
  PENDING: { next: "PENDING_CFO", by: "hodApprovedByName", id: "hodApprovedById", at: "hodApprovedAt", label: "Overall Project Manager" },
  PENDING_HOD: { next: "PENDING_CFO", by: "hodApprovedByName", id: "hodApprovedById", at: "hodApprovedAt", label: "Overall Project Manager" },
  PENDING_CFO: { next: "PENDING_MD", by: "cfoApprovedByName", id: "cfoApprovedById", at: "cfoApprovedAt", label: "Procurement Manager" },
  PENDING_MD: { next: "APPROVED", by: "mdApprovedByName", id: "mdApprovedById", at: "mdApprovedAt", label: "Managing Director" },
};
// MRF: Chief Finance Officer -> Managing Director (a legacy PENDING_HOD row is the
// CFO stage). Uses the cfo/md trail fields.
const MRF_FLOW = {
  PENDING: { next: "PENDING_MD", by: "cfoApprovedByName", id: "cfoApprovedById", at: "cfoApprovedAt", label: "Chief Finance Officer" },
  PENDING_HOD: { next: "PENDING_MD", by: "cfoApprovedByName", id: "cfoApprovedById", at: "cfoApprovedAt", label: "Chief Finance Officer" },
  PENDING_CFO: { next: "PENDING_MD", by: "cfoApprovedByName", id: "cfoApprovedById", at: "cfoApprovedAt", label: "Chief Finance Officer" },
  PENDING_MD: { next: "APPROVED", by: "mdApprovedByName", id: "mdApprovedById", at: "mdApprovedAt", label: "Managing Director" },
};
const flowFor = (docType) => (docType === "MRF" ? MRF_FLOW : PR_FLOW);
const PENDING_STAGES = ["PENDING", "PENDING_TM", "PENDING_HOD", "PENDING_CFO", "PENDING_MD"];
const docLabelOf = (docType) => (docType === "MRF" ? "Material requisition" : "Purchase request");
// The stage a technician's request moves to once their Technical Manager approves.
const afterTechStage = (docType) => (docType === "MRF" ? "PENDING_CFO" : "PENDING_HOD");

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
  // Reviewers and the requester may read it. The chosen first approver may read a
  // form assigned to them; a Technical Manager may also read a technician-raised one.
  if (!canReview(user) && pr.requestedById !== user.sub) {
    let allowed = pr.technicalManagerId && pr.technicalManagerId === user.sub;
    if (!allowed && rolesOf(user).includes("TECHNICAL_MANAGER") && pr.requestedById) {
      const reqUser = await prisma.user.findUnique({ where: { id: pr.requestedById }, select: { roles: true } });
      allowed = !!reqUser && (reqUser.roles || []).includes("TECHNICIAN");
    }
    if (!allowed) return Response.json({ error: "Not allowed." }, { status: 403 });
  }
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

  const docLabel = docLabelOf(pr.docType);
  const flowMap = flowFor(pr.docType);

  // Submit a draft for review (creator or admin). PR -> Overall PM (PENDING_HOD),
  // MRF -> CFO (PENDING_CFO).
  if (action === "submit") {
    if (!mine && !isAdmin) return Response.json({ error: "Only the requester or an admin can submit this draft." }, { status: 403 });
    if (pr.status !== "DRAFT") return Response.json({ error: "Only a draft can be submitted." }, { status: 400 });
    // A request with a selected Technical Manager (a technician's) is checked by
    // that TM first; otherwise it enters the normal chain at its first stage.
    const firstStage = pr.technicalManagerId ? "PENDING_TM" : (pr.docType === "MRF" ? "PENDING_CFO" : "PENDING_HOD");
    const updated = await prisma.purchaseRequest.update({ where: { id: pr.id }, data: { status: firstStage } });
    await recordAudit({ actor: user, action: "UPDATE", entity: "PURCHASE_REQUEST", entityId: pr.number, summary: `${docLabel} ${pr.number} submitted for approval by ${user.name}` });
    return Response.json({ ok: true, status: updated.status });
  }

  // First-approver stage: the manager the requester picked (or an admin) checks
  // it, then it enters the normal chain (PR -> Overall PM, MRF -> CFO).
  const firstApproverLabel = "Manager";
  if (action === "approve" && pr.status === "PENDING_TM") {
    if (!canTechApprovePr(pr, user.sub, user)) return Response.json({ error: `Only the ${firstApproverLabel.toLowerCase()} assigned to check this ${docLabel.toLowerCase()} can sign it off.` }, { status: 403 });
    const next = afterTechStage(pr.docType);
    const updated = await prisma.purchaseRequest.update({ where: { id: pr.id }, data: { status: next, techApprovedByName: user.name, techApprovedById: user.sub || null, techApprovedAt: now } });
    await recordAudit({ actor: user, action: "APPROVE", entity: "PURCHASE_REQUEST", entityId: pr.number, summary: `${docLabel} ${pr.number} checked by ${user.name} (${firstApproverLabel})` });
    return Response.json({ ok: true, status: updated.status });
  }
  if (action === "decline" && pr.status === "PENDING_TM") {
    if (!canTechApprovePr(pr, user.sub, user)) return Response.json({ error: `Only the ${firstApproverLabel.toLowerCase()} assigned to check this ${docLabel.toLowerCase()} can act on it.` }, { status: 403 });
    const comment = String(body.comment || "").trim();
    if (!comment) return Response.json({ error: "A reason is required to decline." }, { status: 400 });
    const updated = await prisma.purchaseRequest.update({ where: { id: pr.id }, data: { status: "DECLINED", reviewedByName: user.name, reviewedById: user.sub || null, reviewedAt: now, reviewComment: comment } });
    await recordAudit({ actor: user, action: "REJECT", entity: "PURCHASE_REQUEST", entityId: pr.number, summary: `${docLabel} ${pr.number} declined by ${user.name} (${firstApproverLabel}) — "${comment}"` });
    return Response.json({ ok: true, status: updated.status });
  }

  // Approve the current stage, moving it up the chain.
  if (action === "approve") {
    const flow = flowMap[pr.status];
    if (!flow) return Response.json({ error: "This isn't awaiting approval." }, { status: 400 });
    if (!canApproveDocStage(pr.docType, pr.status, user)) return Response.json({ error: `Only the ${flow.label} can approve this stage.` }, { status: 403 });
    const data = { [flow.by]: user.name, [flow.id]: user.sub || null, [flow.at]: now, status: flow.next };
    if (flow.next === "APPROVED") { data.reviewedByName = user.name; data.reviewedById = user.sub || null; data.reviewedAt = now; }
    const updated = await prisma.purchaseRequest.update({ where: { id: pr.id }, data });
    await recordAudit({ actor: user, action: "APPROVE", entity: "PURCHASE_REQUEST", entityId: pr.number, summary: `${docLabel} ${pr.number} approved by ${user.name} (${flow.label})${flow.next === "APPROVED" ? " — fully approved" : ""}` });
    return Response.json({ ok: true, status: updated.status });
  }

  // Decline at any stage -> DECLINED (needs a reason).
  if (action === "decline") {
    const flow = flowMap[pr.status];
    if (!flow) return Response.json({ error: "This isn't awaiting approval." }, { status: 400 });
    if (!canApproveDocStage(pr.docType, pr.status, user)) return Response.json({ error: `Only the ${flow.label} can act on this stage.` }, { status: 403 });
    const comment = String(body.comment || "").trim();
    if (!comment) return Response.json({ error: "A reason is required to decline." }, { status: 400 });
    const updated = await prisma.purchaseRequest.update({
      where: { id: pr.id },
      data: { status: "DECLINED", reviewedByName: user.name, reviewedById: user.sub || null, reviewedAt: now, reviewComment: comment },
    });
    await recordAudit({ actor: user, action: "REJECT", entity: "PURCHASE_REQUEST", entityId: pr.number, summary: `${docLabel} ${pr.number} declined by ${user.name} (${flow.label}) — "${comment}"` });
    return Response.json({ ok: true, status: updated.status });
  }

  // MRF only: assign a responsible person after MD approval (optional).
  if (action === "assign") {
    if (pr.docType !== "MRF") return Response.json({ error: "Assignment applies to material requisitions." }, { status: 400 });
    if (!canApproveDocStage("MRF", "PENDING_MD", user)) return Response.json({ error: "Only the Managing Director can assign a responsible person." }, { status: 403 });
    if (pr.status !== "APPROVED") return Response.json({ error: "The MRF must be approved before it can be assigned." }, { status: 400 });
    const name = String(body.assignedToName || "").trim().slice(0, 120) || null;
    const id = String(body.assignedToId || "").trim() || null;
    const updated = await prisma.purchaseRequest.update({ where: { id: pr.id }, data: { assignedToName: name, assignedToId: id, assignedAt: (name || id) ? now : null } });
    await recordAudit({ actor: user, action: "UPDATE", entity: "PURCHASE_REQUEST", entityId: pr.number, summary: `${docLabel} ${pr.number} ${name ? `assigned to ${name}` : "assignment cleared"} by ${user.name}` });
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
