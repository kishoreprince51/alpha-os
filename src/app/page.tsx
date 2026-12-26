import { AlphaShell } from "@/components/alpha/shell";
import { requirePageOwner } from "@/lib/auth-page";

export const dynamic = "force-dynamic";

export default async function Page() {
  await requirePageOwner();
  return <AlphaShell />;
}
