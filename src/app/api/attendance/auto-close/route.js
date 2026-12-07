import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { closeStaleOpenShifts } from "@/lib/attendanceAutoClose";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/attendance/auto-close — clock out any worker still clocked in beyond
// the 10-hour window (a real OUT event at the 10h mark). It is idempotent and safe
// to call repeatedly. Intended to be run on a schedule (e.g. a cron hitting this
// every 10–15 minutes) so workers who never return are closed even when nobody is
// clocking. Active sites also self-heal on each punch, and viewing the attendance
// board triggers a pass, so the schedule is a backstop rather than a requirement.
//
// Access: a signed-in user, OR an automated caller presenting the CRON_SECRET in
// the `x-cron-key` header (when that env var is set).
export async function POST(req) {
  const cronKey = req.headers.get("x-cron-key") || "";
  const secret = process.env.CRON_SECRET || "";
  const viaCron = secret && cronKey && cronKey === secret;
  if (!viaCron) {
    try {
      await requireUser();
    } catch (res) {
      return res;
    }
  }
  const closed = await closeStaleOpenShifts(prisma);
  return Response.json({ ok: true, closed });
}
