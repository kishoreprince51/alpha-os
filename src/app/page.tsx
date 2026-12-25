import { OfficeApp } from "@/components/office/office-app";
import { requirePageOwner } from "@/lib/auth-page";

export const dynamic = "force-dynamic";

export default async function Page() {
  await requirePageOwner();
  return <OfficeApp />;
}
