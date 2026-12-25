import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import {
  SESSION_COOKIE,
  devBypassEnabled,
  parseSessionValue,
  sessionSecret,
} from "./auth-config";
import { verifySessionValue } from "./auth-core";
import { authenticateToken } from "./auth-sessions";

function pageDevBypassActive(headersValue: Headers): boolean {
  return devBypassEnabled() && headersValue.get("x-alpha-dev-bypass") === "1";
}

/** Database-check a signed cookie before rendering protected server pages. */
export async function hasPageOwnerSession(): Promise<boolean> {
  const requestHeaders = await headers();
  if (pageDevBypassActive(requestHeaders)) return true;
  const store = await cookies();
  const raw = store.get(SESSION_COOKIE)?.value;
  if (!raw) return false;
  const secret = sessionSecret();
  if (secret && !verifySessionValue(raw, secret)) return false;
  const parsed = parseSessionValue(raw);
  return !!(await authenticateToken(parsed.token));
}

export async function requirePageOwner(): Promise<void> {
  if (!await hasPageOwnerSession()) redirect("/login");
}
