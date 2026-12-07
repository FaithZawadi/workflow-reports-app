import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { rolesOf } from "@/lib/roles";
import { workerWhere } from "@/lib/attendanceScope";
import { recordAudit } from "@/lib/audit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/attendance/wages/paid-through — record how far casual daily wages have
// been paid. Admin only ("the admin updates paid periods"). Sets each matching
// casual worker's wagesPaidThrough so the daily-wages report shows every shift-day
// on or before that date as PAID. Scope with site / workerId / registeredBy;
// omit them to apply to all casual workers. Pass `through: null` to clear it.
// Body: { through: "YYYY-MM-DD" | null, site?, workerId?, registeredBy? }.
export async function POST(req) {
  let user;
  try {
    user = await requireUser();
    if (!rolesOf(user).includes("ADMIN")) {
      return Response.json({ error: "Only an administrator can update paid periods." }, { status: 403 });
    }
  } catch (res) {
    return res;
  }

  const body = await req.json().catch(() => ({}));
  const through = body.through == null || body.through === "" ? null : String(body.through).slice(0, 10);
  if (through !== null && !/^\d{4}-\d{2}-\d{2}$/.test(through)) {
    return Response.json({ error: "Give a valid date (YYYY-MM-DD) to mark paid through, or clear it." }, { status: 400 });
  }

  const site = (body.site || "").trim();
  const workerId = (body.workerId || "").trim();
  const registeredBy = body.registeredBy || undefined;

  const where = {
    kind: "CASUAL",
    ...workerWhere(user, registeredBy),
    ...(site ? { siteName: site } : {}),
    ...(workerId ? { id: workerId } : {}),
  };

  const r = await prisma.worker.updateMany({ where, data: { wagesPaidThrough: through } });

  await recordAudit({
    actor: user, action: "UPDATE", entity: "WAGE_PAID_THROUGH", entityId: null,
    summary: `${user.name} ${through ? `marked casual wages paid through ${through}` : "cleared the casual wages paid-through date"} for ${r.count} worker${r.count === 1 ? "" : "s"}${site ? ` · site ${site}` : ""}`,
  });

  return Response.json({ ok: true, updated: r.count, through });
}
