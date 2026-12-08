import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { canSeePettyCash } from "@/lib/roles";
import { renderPettyCashPdf } from "@/lib/pettyCashPdf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/petty-cash/[id]/pdf — the form as a PDF. ?download=1 forces download.
export async function GET(req, { params }) {
  let user;
  try {
    user = await requireUser();
  } catch (res) {
    return res;
  }
  if (!canSeePettyCash(user)) return Response.json({ error: "Not allowed." }, { status: 403 });

  const form = await prisma.pettyCash.findUnique({ where: { id: params.id } });
  if (!form) return Response.json({ error: "Not found." }, { status: 404 });

  const download = new URL(req.url).searchParams.get("download");
  const buffer = await renderPettyCashPdf(form);

  return new Response(buffer, {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${form.number}.pdf"`,
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
}
