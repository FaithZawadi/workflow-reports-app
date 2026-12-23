import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { canFileReports, canApproveClients, canRegisterClientsDirectly } from "@/lib/roles";
import { notifyApprovers } from "@/lib/approvals";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

const isEmail = (v) => /\S+@\S+\.\S+/.test(v || "");
const KINDS = ["SUPERVISOR", "MANAGER"];

const shape = (c) => ({
  id: c.id,
  clientId: c.clientId,
  clientName: c.client?.name || null,
  kind: c.kind,
  name: c.name,
  email: c.email,
  phone: c.phone || null,
  approvalStatus: c.approvalStatus,
  registeredByName: c.registeredByName || null,
  approvedByName: c.approvedByName || null,
  createdAt: c.createdAt,
});

// GET /api/client-contacts
//   ?clientId=X            → that client's contacts (approvers see all; others
//                            see only APPROVED — the filing picklist)
//   ?clientId=X&status=... → filter to one approval status
//   ?pending=1             → every pending contact across clients (approvers)
export async function GET(req) {
  let user;
  try {
    user = await requireUser();
  } catch (res) {
    return res;
  }

  const { searchParams } = new URL(req.url);
  const clientId = searchParams.get("clientId");
  const status = searchParams.get("status");
  const pending = searchParams.get("pending");
  const approver = canApproveClients(user);

  if (pending) {
    if (!approver) return Response.json({ contacts: [] });
    const rows = await prisma.clientContact.findMany({
      where: { approvalStatus: "PENDING", active: true },
      orderBy: { createdAt: "asc" },
      include: { client: { select: { name: true } } },
    });
    return Response.json({ contacts: rows.map(shape) });
  }

  if (!clientId) return Response.json({ contacts: [] });

  // Non-approvers only ever see approved, active contacts (the filing options).
  const where = { clientId, active: true };
  if (status && ["PENDING", "APPROVED", "REJECTED"].includes(status)) where.approvalStatus = status;
  else if (!approver) where.approvalStatus = "APPROVED";

  const rows = await prisma.clientContact.findMany({
    where,
    orderBy: [{ kind: "asc" }, { createdAt: "asc" }],
    include: { client: { select: { name: true } } },
  });
  return Response.json({ contacts: rows.map(shape) });
}

// POST /api/client-contacts — register a client supervisor/manager.
// Body: { clientId, kind, name, email, phone }. Technicians register; the
// contact stays PENDING until an approver confirms it. Approvers (and when
// client approval is switched off) register approved outright.
export async function POST(req) {
  let user;
  try {
    user = await requireUser();
  } catch (res) {
    return res;
  }
  if (!canFileReports(user) && !canApproveClients(user) && !canRegisterClientsDirectly(user))
    return Response.json({ error: "Not allowed." }, { status: 403 });

  const b = await req.json().catch(() => ({}));
  const clientId = String(b.clientId || "").trim();
  const kind = String(b.kind || "").trim().toUpperCase();
  const name = String(b.name || "").trim();
  const email = String(b.email || "").trim().toLowerCase();
  const phone = String(b.phone || "").trim() || null;

  if (!clientId) return Response.json({ error: "Missing client." }, { status: 400 });
  if (!KINDS.includes(kind)) return Response.json({ error: "Choose supervisor or manager." }, { status: 400 });
  if (!name) return Response.json({ error: "Enter the contact's name." }, { status: 400 });
  if (!isEmail(email)) return Response.json({ error: "Enter a valid email." }, { status: 400 });

  const client = await prisma.client.findUnique({ where: { id: clientId }, select: { id: true, name: true } });
  if (!client) return Response.json({ error: "Client not found." }, { status: 404 });

  // Already registered? Reuse it rather than create a duplicate.
  const existing = await prisma.clientContact.findUnique({
    where: { clientId_kind_email: { clientId, kind, email } },
    include: { client: { select: { name: true } } },
  });
  if (existing) return Response.json({ contact: shape(existing), existing: true });

  const settings = await getSettings().catch(() => ({ workflow: {} }));
  const approvalRequired = settings?.workflow?.clientApprovalRequired !== false;
  const selfApproves = !approvalRequired || canApproveClients(user);

  const created = await prisma.clientContact.create({
    data: {
      clientId,
      kind,
      name,
      email,
      phone,
      approvalStatus: selfApproves ? "APPROVED" : "PENDING",
      registeredById: user.sub,
      registeredByName: user.name,
      approvedByName: selfApproves ? user.name : null,
      approvedAt: selfApproves ? new Date() : null,
    },
    include: { client: { select: { name: true } } },
  });

  await recordAudit({
    actor: user,
    action: "CREATE",
    entity: "CLIENT_CONTACT",
    entityId: created.id,
    summary: selfApproves
      ? `Client ${kind.toLowerCase()} ${name} <${email}> added to ${client.name} by ${user.name}`
      : `Client ${kind.toLowerCase()} ${name} <${email}> registered for ${client.name} by ${user.name} — pending approval`,
  });

  if (!selfApproves) {
    await notifyApprovers({
      title: `Client contact approval · ${client.name}`,
      body: `${user.name} registered ${name} (${kind.toLowerCase()}, ${email}) for ${client.name} — approve or reject.`,
      exceptUserId: user.sub,
    });
  }

  return Response.json({ contact: shape(created) });
}
