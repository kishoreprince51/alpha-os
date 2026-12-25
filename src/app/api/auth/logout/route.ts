/**
 * POST /api/auth/logout — revoke the current session and clear the cookie.
 * Idempotent: calling it without a session still succeeds.
 */
import { ok } from "@/lib/api";
import {
  SESSION_COOKIE,
  parseSessionValue,
  parseCookieHeader,
  trustedClientIpFromHeaders,
} from "@/lib/auth-config";
import { revokeToken, auditAuth } from "@/lib/auth-sessions";
import { clearSessionCookie } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const raw = parseCookieHeader(req.headers.get("cookie"), SESSION_COOKIE);
  const token = raw ? parseSessionValue(raw).token : null;
  const revoked = token ? await revokeToken(token, "LOGOUT").catch(() => false) : false;
  await clearSessionCookie();
  await auditAuth("LOGOUT", revoked ? "session revoked by owner" : "logout without an active session", trustedClientIpFromHeaders(req.headers));
  return ok({ ok: true, revoked });
}
