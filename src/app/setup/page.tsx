import { redirect } from "next/navigation";
import { OwnerSetupForm } from "@/components/auth/owner-setup-form";
import { getOwnerInitializationState } from "@/lib/auth/owner-state";

export const dynamic = "force-dynamic";
export const metadata = { title: "Owner initialization — Alpha OS" };

export default async function SetupPage() {
  let state: Awaited<ReturnType<typeof getOwnerInitializationState>>;
  try {
    state = await getOwnerInitializationState();
  } catch {
    return <OwnerSetupForm setupConfigured={false} dbError="The database is unavailable. Run the safe database migration, then retry." />;
  }
  if (state.setupLocked) redirect("/login");

  const setupConfigured = (process.env.OWNER_SETUP_TOKEN?.trim().length ?? 0) >= 32
    && (process.env.AUTH_SESSION_SECRET?.trim().length ?? 0) >= 32;
  return <OwnerSetupForm setupConfigured={setupConfigured} dbError={null} />;
}
