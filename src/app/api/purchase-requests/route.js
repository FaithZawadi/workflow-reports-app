import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { nextSerial } from "@/lib/serial";
import { recordAudit } from "@/lib/audit";
import { rolesOf, PR_CREATE_ROLES, PR_REVIEW_ROLES, isTechnician, canBePrTechManager } from "@/lib/roles";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

const canCreate = (user) => rolesOf(user).some((r) => PR_CREATE_ROLES.includes(r));
const canReview = (user) => rolesOf(user).some((r) => PR_REVIEW_ROLES.includes(r));

function cleanItems(raw) {
  return (Array.isArray(raw) ? raw : [])
    .map((it) => ({
      description: String(it.description || "").trim(),
      qty: Number(it.qty) || 0,
      unit: String(it.unit || "EA").trim() || "EA",
      estUnitPrice: Number(it.estUnitPrice) || 0,
    }))
    .filter((it) => it.description);
}
const estTotalOf = (items) => items.reduce((s, it) => s + (Number(it.qty) || 0) * (Number(it.estUnitPrice) || 0), 0);

// GET /api/purchase-requests?status=&q= — reviewers see all; everyone else sees
// only the requests they raised.
export async function GET(req) {
  let user;
  try {
    user = await requireUser();
  } catch (res) {
    return res;
  }
  if (!canCreate(user)) return Response.json({ error: "Not allowed." }, { status: 403 });

  const { searchParams } = new URL(req.url);
  const status = searchParams.get("status");
  const q = (searchParams.get("q") || "").trim();
  const docType = searchParams.get("docType");
  const where = { AND: [] };
  if (docType === "PR" || docType === "MRF") where.AND.push({ docType });
  const roles = rolesOf(user);
  const isAdmin = roles.includes("ADMIN");
  const isReviewer = canReview(user);
  const isTechMgr = roles.includes("TECHNICAL_MANAGER");
  if (isAdmin) {
    // admins see everything
  } else if (isReviewer) {
    // reviewers see all submitted requests, but a DRAFT stays private to its author
    where.AND.push({ OR: [{ status: { not: "DRAFT" } }, { requestedById: user.sub || "__none__" }] });
  } else if (isTechMgr) {
    // A Technical Manager sees every technician-raised request (oversight), plus
    // the ones assigned to them and their own — but a DRAFT stays private.
    const techUsers = await prisma.user.findMany({ where: { roles: { has: "TECHNICIAN" } }, select: { id: true } });
    const techIds = techUsers.map((t) => t.id);
    where.AND.push({
      OR: [
        { requestedById: user.sub || "__none__" },
        { technicalManagerId: user.sub || "__none__" },
        { AND: [{ requestedById: { in: techIds.length ? techIds : ["__none__"] } }, { status: { not: "DRAFT" } }] },
      ],
    });
  } else {
    where.AND.push({ requestedById: user.sub || "__none__" }); // non-reviewers see only their own (incl. own drafts)
  }
  if (status && status !== "all") where.AND.push({ status });
  if (q) {
    where.AND.push({
      OR: [
        { number: { contains: q, mode: "insensitive" } },
        { title: { contains: q, mode: "insensitive" } },
        { suggestedSupplier: { contains: q, mode: "insensitive" } },
        { requestedByName: { contains: q, mode: "insensitive" } },
      ],
    });
  }

  const requests = await prisma.purchaseRequest.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: 300,
  });
  return Response.json({ requests, canReview: canReview(user) });
}

// POST /api/purchase-requests — raise a purchase request.
export async function POST(req) {
  let user;
  try {
    user = await requireUser();
  } catch (res) {
    return res;
  }
  if (!canCreate(user)) return Response.json({ error: "Not allowed." }, { status: 403 });

  let body;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Invalid request" }, { status: 400 });
  }

  const items = cleanItems(body.items);
  if (items.length === 0) return Response.json({ error: "Add at least one item you need." }, { status: 400 });

  const settings = await getSettings();
  const currency = String(body.currency || settings.finance?.currency || "KES");
  // Document type decides the number series and the approval chain.
  const docType = body.docType === "MRF" ? "MRF" : "PR";

  // A technician must nominate the Technical Manager who checks their request
  // first (status PENDING_TM), before the normal chain. Non-technician creators
  // keep the existing chain and don't pick a TM.
  const creatorIsTechnician = isTechnician(user);
  let technicalManagerId = null;
  let technicalManagerName = null;
  if (creatorIsTechnician) {
    const tmId = String(body.technicalManagerId || "").trim();
    if (!tmId) return Response.json({ error: "Select the technical manager who should check this request." }, { status: 400 });
    const tm = await prisma.user.findUnique({ where: { id: tmId }, select: { id: true, name: true, active: true, roles: true } });
    if (!tm || !tm.active || !canBePrTechManager(tm)) {
      return Response.json({ error: "Pick an active technical manager to check this request." }, { status: 400 });
    }
    technicalManagerId = tm.id;
    technicalManagerName = tm.name;
  }

  const number = await nextSerial(docType);

  const toDate = (v) => {
    if (!v) return null;
    const d = new Date(v);
    return isNaN(d) ? null : d;
  };

  // Submitted first stage: a technician's request goes to its selected Technical
  // Manager (PENDING_TM); otherwise PR -> Overall PM (PENDING_HOD), MRF -> CFO.
  const firstStage = creatorIsTechnician ? "PENDING_TM" : (docType === "MRF" ? "PENDING_CFO" : "PENDING_HOD");

  const created = await prisma.purchaseRequest.create({
    data: {
      number,
      docType,
      status: body.draft === true ? "DRAFT" : firstStage,
      requestedByName: user.name,
      requestedById: user.sub || null,
      technicalManagerId,
      technicalManagerName,
      title: String(body.title || "").trim() || null,
      justification: String(body.justification || "").trim() || null,
      projectName: String(body.projectName || "").trim().slice(0, 160) || null,
      projectNumber: String(body.projectNumber || "").trim().slice(0, 60) || null,
      storeName: String(body.storeName || "").trim().slice(0, 120) || null,
      checkedByName: String(body.checkedByName || "").trim().slice(0, 120) || null,
      paymentMode: String(body.paymentMode || "").trim().slice(0, 60) || null,
      paymentTerms: String(body.paymentTerms || "").trim().slice(0, 120) || null,
      payeeName: String(body.payeeName || "").trim().slice(0, 160) || null,
      paymentAccount: String(body.paymentAccount || "").trim().slice(0, 160) || null,
      items,
      suggestedSupplier: String(body.suggestedSupplier || "").trim() || null,
      requiredBy: toDate(body.requiredBy),
      currency,
      estTotal: Math.round(estTotalOf(items) * 100) / 100,
    },
  });

  await recordAudit({
    actor: user,
    action: "CREATE",
    entity: "PURCHASE_REQUEST",
    entityId: created.number,
    summary: `${docType === "MRF" ? "Material requisition" : "Purchase request"} ${created.number} raised by ${user.name}`,
  });

  return Response.json({ id: created.id, number: created.number });
}
