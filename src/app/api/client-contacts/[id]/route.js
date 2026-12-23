import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { canApproveClients } from "@/lib/roles";
import { notifyUsers } from "@/lib/notify";

export const dynamic = "force-dynamic";

// POST /api/client-contacts/[id] — an approver approves or rejects a registered
// client contact. Body: { decision: "approve"|"reject", note }.
export async function POST(req, { params }) {
  let user;
  try {
    user = await requireUser();
  } catch (res) {
    return res;
  }
  if (!canApproveClients(user)) return Response.json({ error: "Only an approver can act on this." }, { status: 403 });

  const contact = await prisma.clientContact.findUnique({
    where: { id: params.id },
    include: { client: { select: { name: true } } },
  });
  if (!contact) return Response.json({ error: "Contact not found." }, { status: 404 });
  if (contact.approvalStatus !== "PENDING") return Response.json({ error: "This contact has already been decided." }, { status: 400 });

  const b = await req.json().catch(() => ({}));
  const approve = b.decision === "approve";
  const note = String(b.note || "").trim() || null;

  const updated = await prisma.clientContact.update({
    where: { id: contact.id },
    data: {
      approvalStatus: approve ? "APPROVED" : "REJECTED",
      approverId: user.sub,
      approvedByName: user.name,
      approvedAt: new Date(),
      approvalNote: note,
      ...(approve ? {} : { active: false }),
    },
  });

  await recordAudit({
    actor: user,
    action: "UPDATE",
    entity: "CLIENT_CONTACT",
    entityId: contact.id,
    summary: `Client ${contact.kind.toLowerCase()} ${contact.name} <${contact.email}> (${contact.client?.name || "—"}) ${approve ? "approved" : "rejected"} by ${user.name}${note ? ` — ${note}` : ""}`,
  });

  if (contact.registeredById) {
    try {
      await notifyUsers([contact.registeredById], {
        type: approve ? "DECISION" : "FAILURE",
        title: `Client contact ${approve ? "approved" : "rejected"} · ${contact.name}`,
        body: approve
          ? `${user.name} approved ${contact.name} (${contact.kind.toLowerCase()}) for ${contact.client?.name || "the client"}.`
          : `${user.name} rejected ${contact.name}${note ? `: ${note}` : ""}.`,
        link: "/clients/pending",
      });
    } catch {
      /* best-effort */
    }
  }

  return Response.json({ ok: true, approvalStatus: updated.approvalStatus });
}

// DELETE /api/client-contacts/[id] — an approver removes a contact (soft: it is
// deactivated so it drops out of the pickers but history/audit is kept).
export async function DELETE(_req, { params }) {
  let user;
  try {
    user = await requireUser();
  } catch (res) {
    return res;
  }
  if (!canApproveClients(user)) return Response.json({ error: "Not allowed." }, { status: 403 });

  const contact = await prisma.clientContact.findUnique({
    where: { id: params.id },
    include: { client: { select: { name: true } } },
  });
  if (!contact) return Response.json({ error: "Contact not found." }, { status: 404 });

  await prisma.clientContact.update({ where: { id: contact.id }, data: { active: false } });
  await recordAudit({
    actor: user,
    action: "DELETE",
    entity: "CLIENT_CONTACT",
    entityId: contact.id,
    summary: `Client contact ${contact.name} <${contact.email}> removed from ${contact.client?.name || "—"} by ${user.name}`,
  });
  return Response.json({ ok: true });
}
