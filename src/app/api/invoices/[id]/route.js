import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { rolesOf, MANAGER_ROLES, canApproveInvoiceStage } from "@/lib/roles";
import { computeInvoiceTotals } from "@/lib/invoice";

export const dynamic = "force-dynamic";

const FINANCE_ROLES = [...MANAGER_ROLES, "CFO", "MANAGING_DIRECTOR", "ADMIN"];
const canInvoice = (user) => rolesOf(user).some((r) => FINANCE_ROLES.includes(r));
// Who may view/edit a given invoice: a finance role (managers, CFO, Managing
// Director, admin) or the person who raised it.
const canEditInvoice = (user, invoice) => canInvoice(user) || (invoice.issuedById && invoice.issuedById === user.sub);

export async function GET(_req, { params }) {
  let user;
  try {
    user = await requireUser();
  } catch (res) {
    return res;
  }
  const invoice = await prisma.invoice.findUnique({ where: { id: params.id } });
  if (!invoice) return Response.json({ error: "Invoice not found." }, { status: 404 });
  if (!canEditInvoice(user, invoice)) return Response.json({ error: "Not allowed." }, { status: 403 });
  return Response.json({ invoice });
}

// PATCH — change status (mark paid / cancel / reissue) or edit the invoice.
export async function PATCH(req, { params }) {
  let user;
  try {
    user = await requireUser();
  } catch (res) {
    return res;
  }
  const invoice = await prisma.invoice.findUnique({ where: { id: params.id } });
  if (!invoice) return Response.json({ error: "Invoice not found." }, { status: 404 });

  const body = await req.json().catch(() => ({}));
  const now = new Date();

  // ---- Approval workflow: submit -> CFO -> MD -> issue, plus assignment ------
  if (body.action) {
    if (body.action === "submit") {
      if (!canEditInvoice(user, invoice)) return Response.json({ error: "Only the CFO, a manager or the person who raised this invoice can submit it." }, { status: 403 });
      if (invoice.status !== "DRAFT") return Response.json({ error: "Only a draft invoice can be submitted for approval." }, { status: 400 });
      const updated = await prisma.invoice.update({ where: { id: invoice.id }, data: { status: "PENDING_CFO", approvalComment: null } });
      await recordAudit({ actor: user, action: "UPDATE", entity: "INVOICE", entityId: invoice.number, summary: `Invoice ${invoice.number} submitted for approval by ${user.name}` });
      return Response.json({ ok: true, status: updated.status });
    }
    if (body.action === "approve") {
      if (!canApproveInvoiceStage(invoice.status, user)) return Response.json({ error: "You can't approve this invoice at its current stage." }, { status: 403 });
      const d = {};
      const stage = invoice.status === "PENDING_CFO" ? "CFO" : "MD";
      if (invoice.status === "PENDING_CFO") { d.status = "PENDING_MD"; d.cfoApprovedByName = user.name; d.cfoApprovedById = user.sub || null; d.cfoApprovedAt = now; }
      else if (invoice.status === "PENDING_MD") { d.status = "APPROVED"; d.mdApprovedByName = user.name; d.mdApprovedById = user.sub || null; d.mdApprovedAt = now; }
      else return Response.json({ error: "This invoice isn't awaiting approval." }, { status: 400 });
      const updated = await prisma.invoice.update({ where: { id: invoice.id }, data: d });
      await recordAudit({ actor: user, action: "APPROVE", entity: "INVOICE", entityId: invoice.number, summary: `Invoice ${invoice.number} approved by ${user.name} (${stage})${updated.status === "APPROVED" ? " — fully approved, ready to issue" : ""}` });
      return Response.json({ ok: true, status: updated.status });
    }
    if (body.action === "reject") {
      if (!canApproveInvoiceStage(invoice.status, user)) return Response.json({ error: "You can't act on this invoice at its current stage." }, { status: 403 });
      const comment = String(body.comment || "").trim().slice(0, 500) || null;
      const updated = await prisma.invoice.update({ where: { id: invoice.id }, data: { status: "DRAFT", approvalComment: comment } });
      await recordAudit({ actor: user, action: "REJECT", entity: "INVOICE", entityId: invoice.number, summary: `Invoice ${invoice.number} returned to draft by ${user.name}${comment ? ` — "${comment}"` : ""}` });
      return Response.json({ ok: true, status: updated.status });
    }
    if (body.action === "issue") {
      if (!canEditInvoice(user, invoice)) return Response.json({ error: "Not allowed." }, { status: 403 });
      if (invoice.status !== "APPROVED") return Response.json({ error: "An invoice must be approved by the CFO and the Managing Director before it can be issued." }, { status: 400 });
      const updated = await prisma.invoice.update({ where: { id: invoice.id }, data: { status: "UNPAID", issuedAt: invoice.issuedAt || now } });
      await recordAudit({ actor: user, action: "UPDATE", entity: "INVOICE", entityId: invoice.number, summary: `Invoice ${invoice.number} issued to the client by ${user.name}` });
      return Response.json({ ok: true, status: updated.status });
    }
    if (body.action === "assign") {
      if (!canInvoice(user)) return Response.json({ error: "Not allowed." }, { status: 403 });
      const name = String(body.assignedToName || "").trim().slice(0, 120) || null;
      const id = String(body.assignedToId || "").trim() || null;
      const updated = await prisma.invoice.update({ where: { id: invoice.id }, data: { assignedToName: name, assignedToId: id, assignedAt: (name || id) ? now : null } });
      await recordAudit({ actor: user, action: "UPDATE", entity: "INVOICE", entityId: invoice.number, summary: `Invoice ${invoice.number} ${name ? `assigned to ${name}` : "assignment cleared"} by ${user.name}` });
      return Response.json({ ok: true, status: updated.status });
    }
    return Response.json({ error: "Unknown action." }, { status: 400 });
  }

  // ---- Edits + status (mark paid / unmark / cancel) --------------------------
  // A draft/submitted invoice can be edited by a finance role or by the person
  // who created it.
  if (!canEditInvoice(user, invoice)) return Response.json({ error: "Only the CFO, a manager or the person who raised this invoice can edit it." }, { status: 403 });
  const data = {};

  if (body.status && ["PAID", "UNPAID", "CANCELLED"].includes(body.status)) {
    // First-time issuing (-> UNPAID) goes through the approval + issue flow above,
    // not here; this only marks paid / unmarks / cancels an already-issued invoice.
    if (body.status === "PAID" && invoice.status !== "UNPAID") return Response.json({ error: "Only an issued (unpaid) invoice can be marked paid." }, { status: 400 });
    if (body.status === "UNPAID" && !invoice.issuedAt) return Response.json({ error: "Approve and issue the invoice before it can be marked unpaid." }, { status: 400 });
    data.status = body.status;
    if (body.status === "PAID") data.paidAt = now;
    if (body.status === "UNPAID") data.paidAt = null;
  }

  // Optional edits — recompute money whenever items/rates change.
  const editable = ["subject", "ref", "fileNo", "notes", "terms", "paymentDetails", "amountInWords", "contactPerson", "contactEmail", "contactPhone", "siteName"];
  for (const k of editable) if (body[k] !== undefined) data[k] = String(body[k] || "").trim() || null;
  if (body.dueDate !== undefined) {
    const d = body.dueDate ? new Date(body.dueDate) : null;
    data.dueDate = d && !isNaN(d) ? d : null;
  }

  const willRecompute = body.items !== undefined || body.vatRate !== undefined || body.retentionRate !== undefined;
  if (willRecompute) {
    const items = (Array.isArray(body.items) ? body.items : invoice.items || [])
      .map((it) => ({ description: String(it.description || "").trim(), qty: Number(it.qty) || 0, unit: String(it.unit || "EA").trim() || "EA", unitPrice: Number(it.unitPrice) || 0 }))
      .filter((it) => it.description);
    const vatRate = body.vatRate != null ? Number(body.vatRate) : invoice.vatRate;
    const retentionRate = body.retentionRate != null ? Number(body.retentionRate) : invoice.retentionRate;
    data.items = items;
    data.vatRate = vatRate;
    data.retentionRate = retentionRate;
    Object.assign(data, computeInvoiceTotals(items, vatRate, retentionRate));
  }

  const updated = await prisma.invoice.update({ where: { id: invoice.id }, data });

  await recordAudit({
    actor: user,
    action: "UPDATE",
    entity: "INVOICE",
    entityId: invoice.number,
    summary: `Invoice ${invoice.number} ${data.status ? `marked ${data.status}` : "edited"} by ${user.name}`,
  });

  return Response.json({ ok: true, status: updated.status });
}
