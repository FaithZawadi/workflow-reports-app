import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { nextSerial } from "@/lib/serial";
import { recordAudit } from "@/lib/audit";
import { canSeePettyCash, canCreatePettyCash } from "@/lib/roles";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

// GET /api/petty-cash?kind=&status=&q=
export async function GET(req) {
  let user;
  try {
    user = await requireUser();
  } catch (res) {
    return res;
  }
  if (!canSeePettyCash(user)) return Response.json({ error: "Not allowed." }, { status: 403 });

  const { searchParams } = new URL(req.url);
  const kind = searchParams.get("kind");
  const status = searchParams.get("status");
  const q = (searchParams.get("q") || "").trim();
  const where = { AND: [] };
  if (kind && kind !== "all") where.AND.push({ kind });
  if (status && status !== "all") where.AND.push({ status });
  if (q) {
    where.AND.push({
      OR: [
        { number: { contains: q, mode: "insensitive" } },
        { payeeName: { contains: q, mode: "insensitive" } },
        { beingAdvanceFor: { contains: q, mode: "insensitive" } },
        { allocationAccount: { contains: q, mode: "insensitive" } },
      ],
    });
  }

  const forms = await prisma.pettyCash.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: 300,
    select: {
      id: true, number: true, kind: true, status: true, date: true, currency: true,
      payeeName: true, amount: true, beingAdvanceFor: true, allocationAccount: true,
      createdByName: true, createdById: true, createdAt: true,
    },
  });
  return Response.json({ forms });
}

// POST /api/petty-cash — raise a petty-cash Voucher or Advance.
export async function POST(req) {
  let user;
  try {
    user = await requireUser();
  } catch (res) {
    return res;
  }
  if (!canCreatePettyCash(user)) return Response.json({ error: "Not allowed." }, { status: 403 });

  let body;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Invalid request" }, { status: 400 });
  }

  const kind = body.kind === "ADVANCE" ? "ADVANCE" : "VOUCHER";
  const settings = await getSettings();
  const currency = String(body.currency || settings.finance?.currency || "KES");
  const payeeName = String(body.payeeName || "").trim();
  if (!payeeName) return Response.json({ error: kind === "ADVANCE" ? "Enter who the advance is paid to." : "Enter the payee." }, { status: 400 });

  const date = body.date ? new Date(body.date) : new Date();

  // Voucher: particulars lines each with an amount; total is their sum.
  // Advance: a single advance amount, with the reason it is being advanced.
  let amount = 0;
  let particulars = null;
  let allocationAccount = null;
  let beingAdvanceFor = null;

  if (kind === "VOUCHER") {
    particulars = (Array.isArray(body.particulars) ? body.particulars : [])
      .map((p) => ({ description: String(p.description || "").trim(), amount: Number(p.amount) || 0 }))
      .filter((p) => p.description || p.amount);
    if (particulars.length === 0) return Response.json({ error: "Add at least one particular line." }, { status: 400 });
    amount = particulars.reduce((s, p) => s + (Number(p.amount) || 0), 0);
    allocationAccount = String(body.allocationAccount || "").trim() || null;
  } else {
    amount = Number(body.amount) || 0;
    if (amount <= 0) return Response.json({ error: "Enter the advance amount." }, { status: 400 });
    beingAdvanceFor = String(body.beingAdvanceFor || "").trim() || null;
  }

  const number = await nextSerial(kind === "ADVANCE" ? "PCA" : "PCV");

  const created = await prisma.pettyCash.create({
    data: {
      number,
      kind,
      status: "DRAFT",
      date: isNaN(date) ? new Date() : date,
      currency,
      payeeName,
      amount,
      amountInWords: String(body.amountInWords || "").trim() || null,
      allocationAccount,
      particulars,
      beingAdvanceFor,
      // "Prepared by" is the person who raises it.
      preparedByName: user.name,
      preparedById: user.sub || null,
      preparedAt: new Date(),
      createdByName: user.name,
      createdById: user.sub || null,
    },
  });

  await recordAudit({
    actor: user,
    action: "CREATE",
    entity: "PETTY_CASH",
    entityId: created.number,
    summary: `Petty cash ${kind === "ADVANCE" ? "advance" : "voucher"} ${created.number} raised by ${user.name} — ${currency} ${amount.toLocaleString()} to ${payeeName}`,
  });

  return Response.json({ id: created.id, number: created.number });
}
