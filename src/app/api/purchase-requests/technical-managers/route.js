import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { rolesOf, PR_CREATE_ROLES, LINE_MANAGER_ROLES } from "@/lib/roles";

export const dynamic = "force-dynamic";

const canCreate = (user) => rolesOf(user).some((r) => PR_CREATE_ROLES.includes(r));

// GET /api/purchase-requests/technical-managers — the active managers a requester
// may pick to approve their PR/MRF first (all managerial roles). Any creator may read it.
export async function GET() {
  let user;
  try {
    user = await requireUser();
  } catch (res) {
    return res;
  }
  if (!canCreate(user)) return Response.json({ error: "Not allowed." }, { status: 403 });

  const managers = await prisma.user.findMany({
    where: { active: true, roles: { hasSome: LINE_MANAGER_ROLES } },
    orderBy: { name: "asc" },
    select: { id: true, name: true },
  });

  return Response.json({ managers: managers.map((m) => ({ id: m.id, name: m.name })) });
}
