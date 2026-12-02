import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { isPasswordDue } from "@/lib/passwordPolicy";
import { isForemanOnly } from "@/lib/roles";
import AppShell from "@/components/AppShell";

export default async function AppLayout({ children }) {
  const claims = await getCurrentUser();
  if (!claims) redirect("/login");

  // A foreman is a clocking-only login — keep them out of the rest of the system.
  if (isForemanOnly(claims)) redirect("/clock");

  const user = await prisma.user.findUnique({
    where: { id: claims.sub },
    include: { client: true },
  });
  if (!user || !user.active) redirect("/login");
  if (isForemanOnly(user)) redirect("/clock");

  const profile = {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    roles: user.roles && user.roles.length ? user.roles : [user.role],
    clientId: user.clientId,
    clientName: user.client?.name || null,
    site: user.site,
    // Prompt to rotate the password every ~2 months (see passwordPolicy.js).
    passwordDue: isPasswordDue(user.passwordChangedAt),
    // Invited users must set their own password before using the app.
    mustChangePassword: !!user.mustChangePassword,
  };

  return <AppShell user={profile}>{children}</AppShell>;
}
