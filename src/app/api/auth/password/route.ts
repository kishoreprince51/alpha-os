/**
 * POST /api/auth/password — change the owner password.
 * Requires a valid session. Verifies the current password, enforces the policy
 * on the new one, rotates the hash and revokes every OTHER session (the current
 * one stays valid). Audited as PASSWORD_CHANGED.
 */
import { ok, fail, readJson } from "@/lib/api";
import { db } from "@/lib/db";
import { clientIpFromHeaders } from "@/lib/auth-config";
import { hashPassword, verifyPassword, validatePasswordPolicy, passwordLimiter } from "@/lib/auth-core";
import { changeOwnerPassword, auditAuth, authenticateToken } from "@/lib/auth-sessions";
import { ownerGuard, currentSessionToken } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const denied = await ownerGuard();
  if (denied) return denied;

  const ip = clientIpFromHeaders(req.headers);
  const key = `password:${ip ?? "local"}`;
  const limit = passwordLimiter.check(key);
  if (!limit.allowed) {
    await auditAuth("RATE_LIMITED", "password-change attempts exhausted", ip);
    return fail("RATE_LIMITED", `Too many attempts — retry in ${limit.retryAfterSec}s`, 429);
  }

  const body = await readJson(req);
  const currentPassword = String(body.currentPassword ?? "");
  const newPassword = body.newPassword;

  const owner = await db.owner.findUnique({ where: { id: "singleton" } });
  if (!owner) return fail("NOT_SET_UP", "No owner account exists", 403);

  if (!verifyPassword(currentPassword, owner.passwordHash)) {
    passwordLimiter.recordFailure(key);
    await auditAuth("LOGIN_DENIED", "password change rejected — wrong current password", ip);
    return fail("INVALID_CREDENTIALS", "Current password is incorrect", 401);
  }

  const policy = validatePasswordPolicy(newPassword);
  if (!policy.ok) {
    passwordLimiter.recordFailure(key);
    return fail("WEAK_PASSWORD", policy.reason, 422);
  }
  if (body.confirmPassword !== newPassword) {
    passwordLimiter.recordFailure(key);
    return fail("BAD_REQUEST", "New passwords do not match", 422);
  }
  if (String(newPassword) === currentPassword) {
    passwordLimiter.recordFailure(key);
    return fail("BAD_REQUEST", "New password must differ from the current one", 422);
  }

  const token = await currentSessionToken();
  const auth = token ? await authenticateToken(token).catch(() => null) : null;
  const { revokedSessions } = await changeOwnerPassword("singleton", hashPassword(String(newPassword)), auth?.sessionId ?? null);
  passwordLimiter.reset(key);
  await auditAuth("PASSWORD_CHANGED", `password rotated; ${revokedSessions} other session(s) revoked`, ip);
  return ok({ changed: true, revokedSessions });
}
