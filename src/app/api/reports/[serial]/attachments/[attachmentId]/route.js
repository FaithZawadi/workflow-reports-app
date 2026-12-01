import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { canView } from "@/lib/rbac";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/reports/[serial]/attachments/[attachmentId]?download=1
// Serve one attached PDF on its own — inline for preview, or as a download.
// The base64 payload is never shipped with the report view, so this is how an
// individual attachment is opened or saved.
export async function GET(req, { params }) {
  let user;
  try {
    user = await requireUser();
  } catch (res) {
    return res;
  }

  const att = await prisma.attachment.findUnique({
    where: { id: params.attachmentId },
    include: { report: true },
  });
  if (!att || att.report?.serial !== params.serial) return Response.json({ error: "Attachment not found." }, { status: 404 });
  if (!canView(att.report, user)) return Response.json({ error: "Not allowed." }, { status: 403 });

  const m = /^data:([^;]+);base64,(.*)$/s.exec(att.dataUrl || "");
  if (!m) return Response.json({ error: "This attachment has no viewable file." }, { status: 422 });
  const mime = m[1] || att.mimeType || "application/pdf";
  const buf = Buffer.from(m[2], "base64");

  const download = new URL(req.url).searchParams.get("download");
  const base = String(att.name || "attachment").replace(/[^\w.\- ]+/g, "_").trim() || "attachment";
  const fname = /\.pdf$/i.test(base) ? base : `${base}.pdf`;
  return new Response(buf, {
    status: 200,
    headers: {
      "Content-Type": mime,
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${fname}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
