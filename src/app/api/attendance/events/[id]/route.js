import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { canApproveShift } from "@/lib/roles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// DELETE /api/attendance/events/[id] — remove an erroneous clock punch so it no
// longer counts toward pay. Managing Director / admin only. Deleting a shift's
// opening IN drops that shift from the report; delete its OUT too to clear both.
export async function DELETE(_req, { params }) {
  let user;
  try {
    user = await requireUser();
    if (!canApproveShift(user)) return Response.json({ error: "Only the Managing Director or an admin can delete clock entries." }, { status: 403 });
  } catch (res) {
    return res;
  }

  const event = await prisma.clockEvent.findUnique({
    where: { id: params.id },
    include: { worker: { select: { name: true } } },
  });
  if (!event) return Response.json({ error: "Clock entry not found." }, { status: 404 });

  await prisma.clockEvent.delete({ where: { id: event.id } });

  const when = new Date(event.at).toLocaleString("en-GB", { timeZone: "Africa/Nairobi" });
  await recordAudit({
    actor: user,
    action: "DELETE",
    entity: "CLOCK_EVENT",
    entityId: event.id,
    summary: `Clock ${event.type} for ${event.worker?.name || "worker"} on ${when}${event.site ? ` (${event.site})` : ""} deleted by ${user.name}`,
  });

  return Response.json({ ok: true });
}
