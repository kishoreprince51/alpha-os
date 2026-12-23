import { db } from "@/lib/db";
import { LoginForm } from "@/components/auth/login-form";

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

  let setupRequired = false;
  let dbError: string | null = null;
  try {
    setupRequired = (await db.owner.count()) === 0;
  } catch (e) {
    dbError =
      "The database is not initialized yet. Run the one-time setup first (setup.ps1 on Windows, or bun run scripts/db_migrate.ts), then reload this page. Details: " +
      String((e as Error)?.message ?? e).slice(0, 120);
  }

  return <LoginForm setupRequired={setupRequired} nextPath={nextPath} dbError={dbError} />;
}
