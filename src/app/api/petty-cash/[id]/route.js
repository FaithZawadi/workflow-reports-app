import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { canSeePettyCash, canApprovePettyStage, canCheckPettyCash, canBePettyChecker, rolesOf } from "@/lib/roles";

export const dynamic = "force-dynamic";

// The creator (or an admin) may view/edit a draft they raised; any reviewer may
// view a form at its sign-off stages.
const canEdit = (user, form) => (form.createdById && form.createdById === user.sub) || rolesOf(user).includes("ADMIN");

export async function GET(_req, { params }) {
  let user;
  try {
    user = await requireUser();
  } catch (res) {
    return res;
  }
  if (!canSeePettyCash(user)) return Response.json({ error: "Not allowed." }, { status: 403 });
  const form = await prisma.pettyCash.findUnique({ where: { id: params.id } });
  if (!form) return Response.json({ error: "Not found." }, { status: 404 });
  return Response.json({ form });
}

// PATCH — workflow action (submit / approve / decline / cancel) or edit a draft.
export async function PATCH(req, { params }) {
  let user;
  try {
    user = await requireUser();
  } catch (res) {
    return res;
  }
  const form = await prisma.pettyCash.findUnique({ where: { id: params.id } });
  if (!form) return Response.json({ error: "Not found." }, { status: 404 });
  const kindLabel = form.kind === "ADVANCE" ? "advance" : "voucher";
  const now = new Date();

  // ---- Workflow: DRAFT -> PENDING_CHECK -> PENDING_CFO -> PENDING_MD -> APPROVED
  const body = await req.json().catch(() => ({}));

  if (body.action) {
    if (body.action === "submit") {
      if (!canEdit(user, form)) return Response.json({ error: "Only the person who raised this form can submit it." }, { status: 403 });
      if (form.status !== "DRAFT" && form.status !== "DECLINED") return Response.json({ error: "Only a draft can be submitted for sign-off." }, { status: 400 });
      if (!form.checkerId) return Response.json({ error: "Assign a line manager to check this form before submitting it." }, { status: 400 });
      const updated = await prisma.pettyCash.update({ where: { id: form.id }, data: { status: "PENDING_CHECK", declineComment: null } });
      await recordAudit({ actor: user, action: "UPDATE", entity: "PETTY_CASH", entityId: form.number, summary: `Petty cash ${kindLabel} ${form.number} submitted for sign-off by ${user.name}` });
      return Response.json({ ok: true, status: updated.status });
    }

    if (body.action === "approve") {
      const canAct = form.status === "PENDING_CHECK"
        ? canCheckPettyCash(form, user.sub, user)
        : canApprovePettyStage(form.status, user);
      if (!canAct) {
        return Response.json({ error: form.status === "PENDING_CHECK"
          ? "Only the line manager assigned to check this form can sign it off at this stage."
          : "You can't sign off this form at its current stage." }, { status: 403 });
      }
      const d = {};
      let stage = "";
      if (form.status === "PENDING_CHECK") {
        stage = "Checked"; d.status = "PENDING_CFO"; d.checkedByName = user.name; d.checkedById = user.sub || null; d.checkedAt = now;
      } else if (form.status === "PENDING_CFO") {
        stage = "CFO"; d.status = "PENDING_MD"; d.cfoApprovedByName = user.name; d.cfoApprovedById = user.sub || null; d.cfoApprovedAt = now;
      } else if (form.status === "PENDING_MD") {
        stage = "MD"; d.status = "APPROVED"; d.mdApprovedByName = user.name; d.mdApprovedById = user.sub || null; d.mdApprovedAt = now;
      } else {
        return Response.json({ error: "This form isn't awaiting sign-off." }, { status: 400 });
      }
      const updated = await prisma.pettyCash.update({ where: { id: form.id }, data: d });
      await recordAudit({ actor: user, action: "APPROVE", entity: "PETTY_CASH", entityId: form.number, summary: `Petty cash ${kindLabel} ${form.number} signed off by ${user.name} (${stage})${updated.status === "APPROVED" ? " — fully authorised" : ""}` });
      return Response.json({ ok: true, status: updated.status });
    }

    if (body.action === "decline") {
      const canAct = form.status === "PENDING_CHECK"
        ? canCheckPettyCash(form, user.sub, user)
        : canApprovePettyStage(form.status, user);
      if (!canAct) return Response.json({ error: "You can't act on this form at its current stage." }, { status: 403 });
      const comment = String(body.comment || "").trim().slice(0, 500) || null;
      const updated = await prisma.pettyCash.update({ where: { id: form.id }, data: { status: "DECLINED", declineComment: comment } });
      await recordAudit({ actor: user, action: "REJECT", entity: "PETTY_CASH", entityId: form.number, summary: `Petty cash ${kindLabel} ${form.number} declined by ${user.name}${comment ? ` — "${comment}"` : ""}` });
      return Response.json({ ok: true, status: updated.status });
    }

    if (body.action === "cancel") {
      if (!canEdit(user, form)) return Response.json({ error: "Only the person who raised this form can cancel it." }, { status: 403 });
      if (form.status === "APPROVED") return Response.json({ error: "A fully authorised form can't be cancelled." }, { status: 400 });
      const updated = await prisma.pettyCash.update({ where: { id: form.id }, data: { status: "CANCELLED" } });
      await recordAudit({ actor: user, action: "UPDATE", entity: "PETTY_CASH", entityId: form.number, summary: `Petty cash ${kindLabel} ${form.number} cancelled by ${user.name}` });
      return Response.json({ ok: true, status: updated.status });
    }

    return Response.json({ error: "Unknown action." }, { status: 400 });
  }

  // ---- Edit a draft (creator/admin only, while still a draft) ----------------
  if (!canEdit(user, form)) return Response.json({ error: "Only the person who raised this form can edit it." }, { status: 403 });
  if (form.status !== "DRAFT" && form.status !== "DECLINED") return Response.json({ error: "Only a draft can be edited." }, { status: 400 });

  const data = {};
  if (body.checkerId !== undefined) {
    const checkerId = String(body.checkerId || "").trim();
    if (!checkerId) return Response.json({ error: "Select the line manager who should check this form." }, { status: 400 });
    const checker = await prisma.user.findUnique({ where: { id: checkerId }, select: { id: true, name: true, active: true, roles: true } });
    if (!checker || !checker.active || !canBePettyChecker(checker)) {
      return Response.json({ error: "Pick an active line manager to check this form." }, { status: 400 });
    }
    data.checkerId = checker.id;
    data.checkerName = checker.name;
  }
  if (body.payeeName !== undefined) data.payeeName = String(body.payeeName || "").trim();
  if (body.amountInWords !== undefined) data.amountInWords = String(body.amountInWords || "").trim() || null;
  if (body.currency !== undefined) data.currency = String(body.currency || "KES");
  if (body.date !== undefined) { const dd = body.date ? new Date(body.date) : null; data.date = dd && !isNaN(dd) ? dd : form.date; }

  if (form.kind === "VOUCHER") {
    if (body.allocationAccount !== undefined) data.allocationAccount = String(body.allocationAccount || "").trim() || null;
    if (body.particulars !== undefined) {
      const particulars = (Array.isArray(body.particulars) ? body.particulars : [])
        .map((p) => ({ description: String(p.description || "").trim(), amount: Number(p.amount) || 0 }))
        .filter((p) => p.description || p.amount);
      data.particulars = particulars;
      data.amount = particulars.reduce((s, p) => s + (Number(p.amount) || 0), 0);
    }
  } else {
    if (body.beingAdvanceFor !== undefined) data.beingAdvanceFor = String(body.beingAdvanceFor || "").trim() || null;
    if (body.amount !== undefined) data.amount = Number(body.amount) || 0;
  }

  const updated = await prisma.pettyCash.update({ where: { id: form.id }, data });
  await recordAudit({ actor: user, action: "UPDATE", entity: "PETTY_CASH", entityId: form.number, summary: `Petty cash ${kindLabel} ${form.number} edited by ${user.name}` });
  return Response.json({ ok: true, status: updated.status });
}
