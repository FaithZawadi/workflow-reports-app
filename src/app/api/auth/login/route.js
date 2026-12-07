import { prisma } from "@/lib/db";
import { verifyPassword, startSession } from "@/lib/auth";
import { hit, peek, reset, clientIp } from "@/lib/rateLimit";
import { recordAudit } from "@/lib/audit";

export async function POST(req) {
  let body;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Invalid request" }, { status: 400 });
  }
  const email = String(body.email || "").trim().toLowerCase();
  const password = String(body.password || "");

  if (!email || !password) {
    return Response.json({ error: "Enter your email and password." }, { status: 400 });
  }

  // Throttle brute-force, counting only FAILED attempts so a successful sign-in
  // never consumes the budget. This matters when many staff share one public IP
  // (an office behind NAT, or a proxy that doesn't forward the real client IP):
  // only wrong passwords count, so a burst of legitimate logins can't lock the
  // whole office out. Limits: 100 failures / 15 min per IP, 5 per account.
  const IP_LIMIT = 100, ACCT_LIMIT = 5;
  const ip = clientIp(req);
  const ipKey = `login:ip:${ip}`;
  const acctKey = `login:acct:${email}`;
  const ipGate = peek(ipKey, { limit: IP_LIMIT });
  const acctGate = peek(acctKey, { limit: ACCT_LIMIT });
  if (!ipGate.ok || !acctGate.ok) {
    return Response.json(
      { error: "Too many attempts. Please wait a few minutes and try again." },
      { status: 429, headers: { "Retry-After": String(ipGate.retryAfter || acctGate.retryAfter || 900) } }
    );
  }

  const user = await prisma.user.findUnique({ where: { email }, include: { client: true } });
  if (!user || !user.active) {
    hit(ipKey, { limit: IP_LIMIT });
    hit(acctKey, { limit: ACCT_LIMIT });
    await recordAudit({
      actor: { name: email }, action: "LOGIN_FAILED", entity: "AUTH", entityId: null,
      summary: `Failed sign-in for ${email}${ip ? ` from ${ip}` : ""} — ${user ? "account is deactivated" : "no such account"}`,
    });
    return Response.json({ error: "Wrong email or password." }, { status: 401 });
  }

  const ok = await verifyPassword(password, user.passwordHash);
  if (!ok) {
    hit(ipKey, { limit: IP_LIMIT });
    hit(acctKey, { limit: ACCT_LIMIT });
    await recordAudit({
      actor: { sub: user.id, name: user.name, role: user.role }, action: "LOGIN_FAILED", entity: "AUTH", entityId: user.id,
      summary: `Failed sign-in for ${user.name} <${email}>${ip ? ` from ${ip}` : ""} — wrong password`,
    });
    return Response.json({ error: "Wrong email or password." }, { status: 401 });
  }

  // Successful login — clear this account's counter.
  reset(acctKey);
  await recordAudit({
    actor: { sub: user.id, name: user.name, role: user.role }, action: "LOGIN", entity: "AUTH", entityId: user.id,
    summary: `${user.name} <${user.email}> signed in${ip ? ` from ${ip}` : ""}`,
  });

  // Every role signs in with just email + password. (The former oversight
  // access-code gate was removed — access is governed by the user's roles.)
  await startSession(user);

  return Response.json({
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      roles: user.roles && user.roles.length ? user.roles : [user.role],
      clientId: user.clientId,
      clientName: user.client?.name || null,
      site: user.site,
    },
  });
}
