/**
 * GET /api/auth/session — public auth state for the login page / clients.
 * Reports whether an owner account exists (setup mode), whether the current
 * request is authenticated, and whether the session signing key is configured.
 * No secret material is ever returned.
 */
import { ok } from "@/lib/api";
import { db } from "@/lib/db";
import {
  SESSION_COOKIE,
  parseSessionValue,
  parseCookieHeader,
  sessionSecret,
} from "@/lib/auth-config";
import { verifySessionValue } from "@/lib/auth-core";
import { authenticateToken } from "@/lib/auth-sessions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  let setupRequired = false;
  let dbReady = true;
  try {
    setupRequired = (await db.owner.count()) === 0;
  } catch {
    dbReady = false;
  }

  let authenticated = false;
  const raw = parseCookieHeader(req.headers.get("cookie"), SESSION_COOKIE);
  if (raw) {
    const secret = sessionSecret();
    const parsed = parseSessionValue(raw);
    if (parsed.token && (!secret || verifySessionValue(raw, secret))) {
      authenticated = !!(await authenticateToken(parsed.token).catch(() => null));
    }
  }

  const res = ok({ setupRequired, authenticated, authConfigured: !!sessionSecret(), dbReady });
  res.headers.set("cache-control", "no-store");
  return res;
}
