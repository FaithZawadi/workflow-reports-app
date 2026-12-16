import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { canCreatePettyCash, PETTY_LINE_MANAGER_ROLES } from "@/lib/roles";

export const dynamic = "force-dynamic";

// GET /api/petty-cash/line-managers — the active line managers a creator may pick
// to perform the first "Checked" sign-off. Any petty-cash creator may read this.
export async function GET() {
  let user;
  try {
    user = await requireUser();
  } catch (res) {
    return res;
  }
  if (!canCreatePettyCash(user)) return Response.json({ error: "Not allowed." }, { status: 403 });

  const managers = await prisma.user.findMany({
    where: { active: true, roles: { hasSome: PETTY_LINE_MANAGER_ROLES } },
    orderBy: { name: "asc" },
    select: { id: true, name: true, roles: true },
  });

  return Response.json({
    managers: managers.map((m) => ({
      id: m.id,
      name: m.name,
      roles: m.roles || [],
    })),
  });
}
