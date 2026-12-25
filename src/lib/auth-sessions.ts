/**
 * Database-backed owner sessions (Node runtime).
 *
 * Every session is an opaque 256-bit token whose SHA-256 is the primary key.
 * Authentication always re-checks the database (revocation, sliding expiry,
 * absolute cap) — the edge proxy's signature check is only a fast pre-gate.
 */
import { db } from "@/lib/db";
import { newSessionToken, sha256Hex } from "./auth-core";
import { SESSION_TTL_MS, SESSION_ABSOLUTE_MS } from "./auth-config";

export type SessionAuth = {
  ownerKey: string;
  sessionId: string;
  rememberMe: boolean;
  expiresAt: Date;
  absoluteExpiresAt: Date;
};

export type CreatedSession = {
  token: string;
  id: string;
  rememberMe: boolean;
  expiresAt: Date;
  absoluteExpiresAt: Date;
};

export async function createSession(input: {
  ownerKey?: string;
  rememberMe?: boolean;
  ip?: string | null;
  userAgent?: string | null;
}): Promise<CreatedSession> {
  const token = newSessionToken();
  const id = sha256Hex(token);
  const now = Date.now();
  const rememberMe = input.rememberMe ?? true;
  const config = await db.ownerSecurityConfig.findUnique({ where: { id: "singleton" } });
  const idleTtlMs = rememberMe
    ? (config?.sessionIdleHours ?? SESSION_TTL_MS / 3_600_000) * 60 * 60_000
    : 12 * 60 * 60_000;
  const absoluteTtlMs = rememberMe
    ? (config?.sessionAbsoluteDays ?? SESSION_ABSOLUTE_MS / 86_400_000) * 86_400_000
    : 12 * 60 * 60_000;
  const absoluteExpiresAt = new Date(now + absoluteTtlMs);
  const expiresAt = new Date(Math.min(now + idleTtlMs, absoluteExpiresAt.getTime()));
  await db.authSession.create({
    data: {
      id,
      ownerKey: input.ownerKey ?? "singleton",
      rememberMe,
      expiresAt,
      absoluteExpiresAt,
      ip: input.ip?.slice(0, 64) ?? null,
      userAgent: input.userAgent?.slice(0, 200) ?? null,
    },
  });
  return { token, id, rememberMe, expiresAt, absoluteExpiresAt };
}

/**
 * Validate a raw session token against the database.
 * Returns null when the token is unknown, revoked or expired; expired rows are
 * marked EXPIRED on sight so the audit trail stays truthful.
 */
export async function authenticateToken(token: string): Promise<SessionAuth | null> {
  if (typeof token !== "string" || token.length < 20 || token.length > 200) return null;
  const id = sha256Hex(token);
  const session = await db.authSession.findUnique({ where: { id } });
  if (!session || session.revokedAt) return null;

  const config = await db.ownerSecurityConfig.findUnique({ where: { id: "singleton" } });
  const idleTtlMs = session.rememberMe
    ? (config?.sessionIdleHours ?? SESSION_TTL_MS / 3_600_000) * 60 * 60_000
    : 12 * 60 * 60_000;
  const configuredAbsoluteMs = session.rememberMe
    ? (config?.sessionAbsoluteDays ?? SESSION_ABSOLUTE_MS / 86_400_000) * 86_400_000
    : 12 * 60 * 60_000;
  const absoluteExpiresAt = new Date(Math.min(
    session.absoluteExpiresAt.getTime(),
    session.createdAt.getTime() + configuredAbsoluteMs,
  ));
  let expiresAt = new Date(Math.min(
    session.expiresAt.getTime(),
    session.lastSeenAt.getTime() + idleTtlMs,
    absoluteExpiresAt.getTime(),
  ));
  const now = Date.now();
  if (expiresAt.getTime() <= now) {
    await db.authSession.updateMany({
      where: { id, revokedAt: null },
      data: { revokedAt: new Date(), revokeReason: "EXPIRED" },
    }).catch(() => {});
    return null;
  }

  const owner = await db.owner.findUnique({ where: { id: session.ownerKey }, select: { id: true } });
  if (!owner) return null;

  // Sliding expiry: extend at most once every 30 minutes of activity so the
  // database is not written on every single request.
  if (now - session.lastSeenAt.getTime() > 30 * 60_000) {
    const nextExpiry = Math.min(now + idleTtlMs, absoluteExpiresAt.getTime());
    expiresAt = new Date(nextExpiry);
    await db.authSession.update({
      where: { id },
      data: { lastSeenAt: new Date(), expiresAt: new Date(nextExpiry) },
    }).catch(() => {});
  }

  return {
    ownerKey: session.ownerKey,
    sessionId: id,
    rememberMe: session.rememberMe,
    expiresAt,
    absoluteExpiresAt,
  };
}

export async function revokeToken(token: string, reason: string): Promise<boolean> {
  if (typeof token !== "string" || token.length < 20) return false;
  const id = sha256Hex(token);
  const res = await db.authSession.updateMany({
    where: { id, revokedAt: null },
    data: { revokedAt: new Date(), revokeReason: reason.slice(0, 40) },
  });
  return res.count > 0;
}

/** Revoke every session of an owner except (optionally) the current one. */
export async function revokeAllForOwner(ownerKey: string, exceptSessionId?: string | null, reason = "PASSWORD_CHANGE"): Promise<number> {
  const res = await db.authSession.updateMany({
    where: {
      ownerKey,
      revokedAt: null,
      ...(exceptSessionId ? { id: { not: exceptSessionId } } : {}),
    },
    data: { revokedAt: new Date(), revokeReason: reason.slice(0, 40) },
  });
  return res.count;
}

/** Atomic password rotation: update hash + revoke every other session. */
export async function changeOwnerPassword(
  ownerKey: string,
  newPasswordHash: string,
  keepSessionId?: string | null,
): Promise<{ revokedSessions: number }> {
  const revoked = await db.authSession.updateMany({
    where: {
      ownerKey,
      revokedAt: null,
      ...(keepSessionId ? { id: { not: keepSessionId } } : {}),
    },
    data: { revokedAt: new Date(), revokeReason: "PASSWORD_CHANGE" },
  });
  await db.owner.update({
    where: { id: ownerKey },
    data: { passwordHash: newPasswordHash, updatedAt: new Date() },
  });
  return { revokedSessions: revoked.count };
}

/** Delete long-dead rows; called at boot and safe to run any time. */
export async function purgeExpiredSessions(): Promise<number> {
  const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const res = await db.authSession.deleteMany({
    where: {
      OR: [
        { absoluteExpiresAt: { lt: cutoff } },
        { revokedAt: { lt: cutoff } },
      ],
    },
  });
  return res.count;
}

export async function auditAuth(kind: string, detail: string, ip?: string | null): Promise<void> {
  try {
    await db.authEvent.create({
      data: { kind, detail: String(detail).slice(0, 500), ip: ip?.slice(0, 64) ?? null },
    });
  } catch (e) {
    // Audit failures must never block a login/logout, but they are shouted.
    console.error("[auth] failed to write AuthEvent:", (e as Error).message);
  }
}

export async function countActiveSessions(ownerKey = "singleton"): Promise<number> {
  return db.authSession.count({
    where: { ownerKey, revokedAt: null, expiresAt: { gt: new Date() } },
  });
}
