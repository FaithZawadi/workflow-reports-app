import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { canManageAttendance } from "@/lib/roles";
import { workerWhere } from "@/lib/attendanceScope";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_IMG = 900 * 1024; // ~900 KB per face selfie
const MAX_DOC = 1800 * 1024; // ~1.8 MB for an ID document scan
const isImg = (s) => typeof s === "string" && /^data:image\/(png|jpe?g|webp);base64,/.test(s);
const clean = (v, n) => String(v || "").trim().slice(0, n) || null;
// A non-negative money amount, or null when blank/invalid.
const money = (v) => {
  if (v === undefined || v === null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
};

async function requireManager() {
  const user = await requireUser();
  if (!canManageAttendance(user)) {
    throw Response.json({ error: "Only a manager can manage attendance." }, { status: 403 });
  }
  return user;
}

// GET /api/attendance/workers — the registered workers (active by default), each
// with their current clocked state so the kiosk can show IN / OUT.
export async function GET(req) {
  let user;
  try {
    user = await requireManager();
  } catch (res) {
    return res;
  }
  const sp = new URL(req.url).searchParams;
  const all = sp.get("all") === "1";
  // Optional kind filter: EXTRA (set-wage helpers) or CASUAL (hour/shift based).
  const kindParam = sp.get("kind");
  const kindWhere = kindParam === "EXTRA" || kindParam === "CASUAL" ? { kind: kindParam } : {};
  // Each manager sees only the workers they registered; admins see all (and may
  // narrow to one registrar with ?registeredBy=).
  const scope = workerWhere(user, sp.get("registeredBy") || undefined);
  // The big ID-document images (idPhoto / idPhotoBack) are deliberately NOT
  // fetched here — they can be ~2 MB per worker and would make this list (which
  // the kiosk reloads often) crawl. They are loaded on demand from
  // GET /api/attendance/workers/[id] when a manager opens a worker's details.
  const workers = await prisma.worker.findMany({
    where: { ...(all ? {} : { active: true }), ...kindWhere, ...scope },
    orderBy: { name: "asc" },
    select: {
      id: true, name: true, phone: true, jobTitle: true, idNumber: true,
      gender: true, address: true, nextOfKin: true, nextOfKinPhone: true,
      dailyWage: true, photo: true, faceDescriptor: true,
      siteId: true, siteName: true, active: true, registeredByName: true, createdAt: true,
      kind: true, extraReason: true, extraWage: true, extraTiming: true,
      clockEvents: { orderBy: { at: "desc" }, take: 1, select: { type: true, at: true } },
    },
  });
  const out = workers.map((w) => ({
    id: w.id,
    name: w.name,
    phone: w.phone,
    jobTitle: w.jobTitle,
    idNumber: w.idNumber,
    gender: w.gender,
    address: w.address,
    nextOfKin: w.nextOfKin,
    nextOfKinPhone: w.nextOfKinPhone,
    dailyWage: w.dailyWage,
    photo: w.photo,
    siteId: w.siteId,
    siteName: w.siteName,
    active: w.active,
    registeredByName: w.registeredByName,
    createdAt: w.createdAt,
    kind: w.kind || "CASUAL",
    extraReason: w.extraReason,
    extraWage: w.extraWage,
    extraTiming: w.extraTiming,
    hasFace: Array.isArray(w.faceDescriptor) && w.faceDescriptor.length > 0,
    faceDescriptor: Array.isArray(w.faceDescriptor) ? w.faceDescriptor : [],
    lastType: w.clockEvents[0]?.type || null,
    lastAt: w.clockEvents[0]?.at || null,
  }));
  return Response.json({ workers: out });
}

// POST /api/attendance/workers — one-time registration of a worker with their
// full details, ID document and assigned site. A person can only be registered
// once (face + ID number are both checked).
export async function POST(req) {
  let user;
  try {
    user = await requireManager();
  } catch (res) {
    return res;
  }
  const body = await req.json().catch(() => ({}));
  const name = clean(body.name, 120);
  if (!name) return Response.json({ error: "A worker name is required." }, { status: 400 });

  const idNumber = clean(body.idNumber, 40);
  if (!idNumber) return Response.json({ error: "The worker's ID number is required." }, { status: 400 });

  const photo = isImg(body.photo) ? body.photo : null;
  if (photo && photo.length > MAX_IMG) return Response.json({ error: "The face photo is too large." }, { status: 413 });

  const idPhoto = isImg(body.idPhoto) ? body.idPhoto : null;
  if (!idPhoto) return Response.json({ error: "Take a photo of the FRONT of the worker's ID." }, { status: 400 });
  if (idPhoto.length > MAX_DOC) return Response.json({ error: "The ID front photo is too large — retake it a little smaller." }, { status: 413 });

  const idPhotoBack = isImg(body.idPhotoBack) ? body.idPhotoBack : null;
  if (!idPhotoBack) return Response.json({ error: "Take a photo of the BACK of the worker's ID." }, { status: 400 });
  if (idPhotoBack.length > MAX_DOC) return Response.json({ error: "The ID back photo is too large — retake it a little smaller." }, { status: 413 });

  const descriptor = Array.isArray(body.faceDescriptor)
    ? body.faceDescriptor.map(Number).filter((n) => Number.isFinite(n)).slice(0, 128)
    : [];

  // No re-registration (1): the same ID number can't be registered twice.
  const dupId = await prisma.worker.findFirst({
    where: { idNumber: { equals: idNumber, mode: "insensitive" } },
    select: { id: true, name: true, active: true },
  });
  if (dupId) {
    // The ID number is the reliable unique key — this block is never overridable.
    return Response.json(
      { error: `ID number ${idNumber} is already registered as “${dupId.name}”${dupId.active ? "" : " (inactive)"}. Each person can only be registered once — change that worker's site instead.`, idDuplicate: true, duplicate: { id: dupId.id, name: dupId.name } },
      { status: 409 }
    );
  }

  // No re-registration (2): flag a very close face match as a possible duplicate.
  // Phone selfies don't separate perfectly, so this is a tight threshold and an
  // OVERRIDABLE warning — if the manager confirms it's a different person
  // (allowFaceDuplicate), registration proceeds. The ID number above remains the
  // hard unique key.
  if (descriptor.length === 128 && !body.allowFaceDuplicate) {
    const DUP_THRESHOLD = 0.42; // stricter than the 0.6 "same person" default to avoid false blocks
    const existing = await prisma.worker.findMany({
      where: { active: true },
      select: { id: true, name: true, jobTitle: true, faceDescriptor: true },
    });
    let best = null;
    for (const w of existing) {
      const d = w.faceDescriptor;
      if (!Array.isArray(d) || d.length !== 128) continue;
      let sum = 0;
      for (let i = 0; i < 128; i++) { const diff = descriptor[i] - d[i]; sum += diff * diff; }
      const dist = Math.sqrt(sum);
      if (best === null || dist < best.dist) best = { dist, id: w.id, name: w.name, jobTitle: w.jobTitle };
    }
    if (best && best.dist < DUP_THRESHOLD) {
      return Response.json(
        {
          error: `This face looks like “${best.name}”${best.jobTitle ? ` (${best.jobTitle})` : ""} who is already registered. If this is the SAME person, change that worker's site instead. If it's a DIFFERENT person, tap “Register anyway”.`,
          faceDuplicate: true,
          duplicate: { id: best.id, name: best.name, jobTitle: best.jobTitle, distance: Math.round(best.dist * 1000) / 1000 },
        },
        { status: 409 }
      );
    }
  }

  // Resolve the assigned site (if any) and snapshot its name.
  let siteId = null;
  let siteName = null;
  if (body.siteId) {
    const site = await prisma.site.findUnique({ where: { id: String(body.siteId) }, select: { id: true, name: true } });
    if (!site) return Response.json({ error: "That site wasn't found — pick it again or add it." }, { status: 400 });
    siteId = site.id;
    siteName = site.name;
  }

  // Extra worker: paid a set wage for the job, not by hours. Requires a reason, a
  // wage and a payment timing. The initial wage needs no approval (only later
  // CHANGES do).
  const EXTRA_TIMINGS = ["IMMEDIATE", "WEEKLY", "MONTHLY", "END_OF_JOB"];
  const kind = body.kind === "EXTRA" ? "EXTRA" : "CASUAL";
  let extraReason = null, extraWage = null, extraTiming = null;
  if (kind === "EXTRA") {
    extraReason = clean(body.extraReason, 200);
    if (!extraReason) return Response.json({ error: "Give a reason for registering this extra worker (e.g. offloading sand)." }, { status: 400 });
    extraWage = money(body.extraWage);
    if (extraWage == null || extraWage <= 0) return Response.json({ error: "Set the wage for this extra worker." }, { status: 400 });
    extraTiming = EXTRA_TIMINGS.includes(body.extraTiming) ? body.extraTiming : null;
    if (!extraTiming) return Response.json({ error: "Choose when this extra worker is paid (Immediate, Weekly, Monthly or End of job)." }, { status: 400 });
  }

  const worker = await prisma.worker.create({
    data: {
      name,
      phone: clean(body.phone, 40),
      jobTitle: clean(body.jobTitle, 60),
      idNumber,
      idPhoto,
      idPhotoBack,
      gender: clean(body.gender, 20),
      address: clean(body.address, 200),
      nextOfKin: clean(body.nextOfKin, 120),
      nextOfKinPhone: clean(body.nextOfKinPhone, 40),
      dailyWage: money(body.dailyWage),
      photo,
      faceDescriptor: descriptor,
      siteId,
      siteName,
      kind,
      extraReason,
      extraWage,
      extraTiming,
      regLat: Number.isFinite(Number(body.regLat)) ? Number(body.regLat) : null,
      regLng: Number.isFinite(Number(body.regLng)) ? Number(body.regLng) : null,
      registeredById: user.sub || null,
      registeredByName: user.name || null,
    },
  });

  await recordAudit({
    actor: user,
    action: "CREATE",
    entity: "WORKER",
    entityId: worker.id,
    summary: `Worker "${worker.name}" (ID ${idNumber}) registered by ${user.name}${siteName ? ` · site ${siteName}` : ""}`,
  });

  return Response.json({ ok: true, worker: { id: worker.id, name: worker.name } });
}
