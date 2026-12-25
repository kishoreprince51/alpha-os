/**
 * POST /api/auth/login — owner sign-in.
 * Rate-limited per client (8 attempts / 15 min), constant-time password check,
 * session issued as an HttpOnly signed cookie. Failures are audited.
 */
import { ok, fail, readJson } from "@/lib/api";
import { db } from "@/lib/db";
import { trustedClientIpFromHeaders } from "@/lib/auth-config";
import { verifyPassword, loginLimiter } from "@/lib/auth-core";
import { createSession, auditAuth } from "@/lib/auth-sessions";
import { setSessionCookie } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const ip = trustedClientIpFromHeaders(req.headers);
  const key = `login:${ip ?? "local"}`;
  const limit = loginLimiter.check(key);
  if (!limit.allowed) {
    await auditAuth("RATE_LIMITED", "login attempts exhausted", ip);
    return fail("RATE_LIMITED", `Too many sign-in attempts — retry in ${limit.retryAfterSec}s`, 429);
  }

  const body = await readJson(req);
  const identifier = typeof body.identifier === "string" ? body.identifier.trim().toLowerCase() : "";
  const password = String(body.password ?? "");
  if (!identifier || identifier.length > 320 || !password || typeof body.rememberMe !== "boolean") {
    loginLimiter.recordFailure(key);
    return fail("BAD_REQUEST", "Enter your username or email, password, and remember-me choice", 422);
  }

  const owner = await db.owner.findFirst({
    where: {
      id: "singleton",
      OR: [
        ...(identifier === "owner" ? [{ username: null, email: null }] : []),
        { username: identifier },
        { email: identifier },
      ],
    },
    select: { id: true, passwordHash: true },
  });
  if (!owner) {
    loginLimiter.recordFailure(key);
    await auditAuth("LOGIN_DENIED", "invalid owner identifier or owner not initialized", ip);
    return fail("INVALID_CREDENTIALS", "Incorrect username/email or password", 401);
  }

  if (!verifyPassword(password, owner.passwordHash)) {
    loginLimiter.recordFailure(key);
    await auditAuth("LOGIN_DENIED", "incorrect password", ip);
    return fail("INVALID_CREDENTIALS", "Incorrect username/email or password", 401);
  }

  const session = await createSession({
    rememberMe: body.rememberMe,
    ip,
    userAgent: req.headers.get("user-agent"),
  });
  await db.owner.update({
    where: { id: "singleton" },
    data: { loginCount: { increment: 1 }, lastLoginAt: new Date() },
  });
  await setSessionCookie(session.token, session.expiresAt, session.rememberMe);
  loginLimiter.reset(key);
  await auditAuth("LOGIN_OK", "owner signed in", ip);
  return ok({ authenticated: true });
}
