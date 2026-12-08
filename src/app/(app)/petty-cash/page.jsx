import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { canSeePettyCash } from "@/lib/roles";
import PettyCash from "@/components/PettyCash";

export const metadata = { title: "Petty cash · QSL" };

export default async function PettyCashPage() {
  const claims = await getCurrentUser();
  if (!claims) redirect("/login");
  if (!canSeePettyCash(claims)) redirect("/dashboard");
  return <PettyCash profile={{ id: claims.sub, role: claims.role, roles: claims.roles, name: claims.name }} />;
}
