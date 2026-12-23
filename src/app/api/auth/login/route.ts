/**
 * POST /api/auth/login — owner sign-in.
 * Rate-limited per client (8 attempts / 15 min), constant-time password check,
 * session issued as an HttpOnly signed cookie. Failures are audited.
 */
import { ok, fail, readJson } from "@/lib/api";
import { db } from "@/lib/db";
import { clientIpFromHeaders } from "@/lib/auth-config";
import { verifyPassword, loginLimiter } from "@/lib/auth-core";
import { createSession, auditAuth } from "@/lib/auth-sessions";
import { setSessionCookie } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const ip = clientIpFromHeaders(req.headers);
  const key = `login:${ip ?? "local"}`;
  const limit = loginLimiter.check(key);
  if (!limit.allowed) {
    await auditAuth("RATE_LIMITED", "login attempts exhausted", ip);
    return fail("RATE_LIMITED", `Too many sign-in attempts — retry in ${limit.retryAfterSec}s`, 429);
  }

  const body = await readJson(req);
  const password = String(body.password ?? "");
  if (!password) {
    loginLimiter.recordFailure(key);
    return fail("BAD_REQUEST", "Password is required", 422);
  }

  const owner = await db.owner.findUnique({ where: { id: "singleton" } });
  if (!owner) {
    loginLimiter.recordFailure(key);
    await auditAuth("LOGIN_DENIED", "no owner account exists yet", ip);
    return fail("NOT_SET_UP", "No owner account — open /login to create one", 403);
  }

  if (!verifyPassword(password, owner.passwordHash)) {
    loginLimiter.recordFailure(key);
    await auditAuth("LOGIN_DENIED", "incorrect password", ip);
    return fail("INVALID_CREDENTIALS", "Incorrect password", 401);
  }

  const session = await createSession({
    ip,
    userAgent: req.headers.get("user-agent"),
  });
  await db.owner.update({
    where: { id: "singleton" },
    data: { loginCount: { increment: 1 }, lastLoginAt: new Date() },
  });
  await setSessionCookie(session.token, session.expiresAt);
  loginLimiter.reset(key);
  await auditAuth("LOGIN_OK", "owner signed in", ip);
  return ok({ authenticated: true });
}
