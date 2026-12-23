/**
 * POST /api/auth/setup — FIRST-TIME owner account creation.
 *
 * Only works while NO owner exists (single-owner app). There is no default
 * password anywhere: the owner picks one here (scrypt-hashed) or the app stays
 * inaccessible. Rate-limited per client; every outcome is written to AuthEvent.
 */
import { ok, fail, readJson } from "@/lib/api";
import { db } from "@/lib/db";
import { clientIpFromHeaders } from "@/lib/auth-config";
import { hashPassword, validatePasswordPolicy, setupLimiter } from "@/lib/auth-core";
import { createSession, auditAuth } from "@/lib/auth-sessions";
import { setSessionCookie } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const ip = clientIpFromHeaders(req.headers);
  const key = `setup:${ip ?? "local"}`;
  const limit = setupLimiter.check(key);
  if (!limit.allowed) {
    await auditAuth("RATE_LIMITED", "owner setup attempts exhausted", ip);
    return fail("RATE_LIMITED", `Too many attempts — retry in ${limit.retryAfterSec}s`, 429);
  }

  let existing = 0;
  try {
    existing = await db.owner.count();
  } catch {
    return fail("DATABASE_UNAVAILABLE", "Database not initialized — run setup.ps1 first", 503);
  }
  if (existing !== 0) {
    setupLimiter.recordFailure(key);
    await auditAuth("SETUP_DENIED", "owner account already exists", ip);
    return fail("ALREADY_SET_UP", "The owner account already exists — sign in instead", 409);
  }

  const body = await readJson(req);
  const password = body.password;
  const policy = validatePasswordPolicy(password);
  if (!policy.ok) {
    setupLimiter.recordFailure(key);
    return fail("WEAK_PASSWORD", policy.reason, 422);
  }
  if (body.confirmPassword !== password) {
    setupLimiter.recordFailure(key);
    return fail("BAD_REQUEST", "Passwords do not match", 422);
  }

  await db.owner.create({
    data: { id: "singleton", passwordHash: hashPassword(String(password)) },
  });

  const session = await createSession({
    ip,
    userAgent: req.headers.get("user-agent"),
  });
  await setSessionCookie(session.token, session.expiresAt);
  setupLimiter.reset(key);
  await auditAuth("OWNER_BOOTSTRAPPED", "owner account created (first-time setup)", ip);
  return ok({ authenticated: true });
}
