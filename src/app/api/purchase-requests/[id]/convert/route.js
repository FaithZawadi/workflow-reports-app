import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { nextSerial } from "@/lib/serial";
import { recordAudit } from "@/lib/audit";
import { rolesOf, LPO_CREATE_ROLES } from "@/lib/roles";
import { getSettings } from "@/lib/settings";
import { computeInvoiceTotals } from "@/lib/invoice";

export const dynamic = "force-dynamic";

const canCreateLpo = (user) => rolesOf(user).some((r) => LPO_CREATE_ROLES.includes(r));

const toDate = (v) => {
  if (!v) return null;
  const d = new Date(v);
  return isNaN(d) ? null : d;
};

// POST /api/purchase-requests/[id]/convert — raise an LPO from an approved
// purchase request. The purchase order details must be filled here, exactly as
// on a normal LPO: supplier and where/how to pay are required. The request's
// line items are carried over (and may be adjusted). Saved as a draft, or
// submitted straight into the approval chain.
export async function POST(req, { params }) {
  let user;
  try {
    user = await requireUser();
  } catch (res) {
    return res;
  }
  if (!canCreateLpo(user)) return Response.json({ error: "Only managers, the CFO or the MD can raise an LPO." }, { status: 403 });

  const body = await req.json().catch(() => ({}));
  const supplierName = String(body.supplierName || "").trim();
  if (!supplierName) return Response.json({ error: "Enter the supplier before raising this as an LPO." }, { status: 400 });
  const paymentTerms = String(body.paymentTerms || "").trim();
  if (!paymentTerms) return Response.json({ error: "Enter the payment terms (where/how to pay) before raising this as an LPO." }, { status: 400 });

  const pr = await prisma.purchaseRequest.findUnique({ where: { id: params.id } });
  if (!pr) return Response.json({ error: "Request not found." }, { status: 404 });
  if (pr.status !== "APPROVED") return Response.json({ error: "Only an approved request can be raised as an LPO." }, { status: 400 });

  const settings = await getSettings();
  const vatRate = body.vatRate != null ? Number(body.vatRate) : (settings.finance?.vatRate ?? 16);
  // Items: use the ones submitted with the order, falling back to the request's.
  const rawItems = Array.isArray(body.items) && body.items.length ? body.items : (Array.isArray(pr.items) ? pr.items : []);
  const items = rawItems
    .map((it) => ({
      description: String(it.description || "").trim(),
      qty: Number(it.qty) || 0,
      unit: String(it.unit || "EA").trim() || "EA",
      // accept either an LPO unitPrice or the request's estimate as the price
      unitPrice: Number(it.unitPrice != null ? it.unitPrice : it.estUnitPrice) || 0,
    }))
    .filter((it) => it.description);
  if (items.length === 0) return Response.json({ error: "The order has no line items." }, { status: 400 });
  const { subtotal, vatAmount, grandTotal } = computeInvoiceTotals(items, vatRate, 0);
  const number = await nextSerial("LPO");
  // "Save draft" keeps it editable; otherwise it enters the approval chain.
  const statusValue = body.draft ? "DRAFT" : "PENDING_TM";

  const lpo = await prisma.lpo.create({
    data: {
      number,
      status: statusValue,
      currency: pr.currency || "KES",
      supplierName,
      supplierContact: String(body.supplierContact || "").trim() || null,
      supplierTel: String(body.supplierTel || "").trim() || null,
      supplierEmail: String(body.supplierEmail || "").trim() || null,
      supplierPin: String(body.supplierPin || "").trim() || null,
      deliverTo: String(body.deliverTo || "").trim() || null,
      deliveryDate: toDate(body.deliveryDate),
      requiredBy: toDate(body.requiredBy) || pr.requiredBy || null,
      paymentTerms,
      paymentMethod: String(body.paymentMethod || "").trim() || null,
      paymentAccount: String(body.paymentAccount || "").trim() || null,
      supplierQuoteRef: String(body.supplierQuoteRef || "").trim() || null,
      subject: String(body.subject || "").trim() || pr.title || null,
      notes: String(body.notes || "").trim() || null,
      items,
      vatRate,
      subtotal,
      vatAmount,
      grandTotal,
      buyerName: user.name,
      raisedByName: user.name,
      raisedById: user.sub || null,
      issuedAt: statusValue === "PENDING_TM" ? new Date() : null,
      fromRequestId: pr.id,
      fromRequestNumber: pr.number,
    },
  });

  await prisma.purchaseRequest.update({
    where: { id: pr.id },
    data: { status: "CONVERTED", lpoId: lpo.id, lpoNumber: lpo.number },
  });

  await recordAudit({
    actor: user,
    action: "CREATE",
    entity: "LPO",
    entityId: lpo.number,
    summary: `LPO ${lpo.number} raised from purchase request ${pr.number} by ${user.name} for ${supplierName}`,
  });

  return Response.json({ lpoId: lpo.id, lpoNumber: lpo.number });
}
