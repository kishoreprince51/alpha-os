import { LoginForm } from "@/components/auth/login-form";
import { redirect } from "next/navigation";
import { getOwnerInitializationState } from "@/lib/auth/owner-state";
import { hasPageOwnerSession } from "@/lib/auth-page";

export const dynamic = "force-dynamic";

export const metadata = { title: "Owner sign-in — Project Alpha" };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const sp = await searchParams;
  let nextPath = "/";
  const candidate = typeof sp.next === "string" ? sp.next : "";
  // Only same-origin relative paths — never an open redirect.
  if (candidate.startsWith("/") && !candidate.startsWith("//") && !candidate.startsWith("/login")) {
    nextPath = candidate;
  }
  if (await hasPageOwnerSession()) redirect(nextPath);

  let dbError: string | null = null;
  let state: Awaited<ReturnType<typeof getOwnerInitializationState>> | null = null;
  try {
    state = await getOwnerInitializationState();
  } catch (e) {
    dbError =
      "The database is not initialized yet. Run the one-time setup first (setup.ps1 on Windows, or bun run scripts/db_migrate.ts), then reload this page. Details: " +
      String((e as Error)?.message ?? e).slice(0, 120);
  }
  if (state && !state.setupLocked) redirect("/setup");
  if (state?.setupLocked && !state.ownerExists) {
    dbError = "Owner initialization is permanently locked, but the owner record is missing. Use the documented offline recovery procedure.";
  }

  return <LoginForm nextPath={nextPath} dbError={dbError} />;
}
