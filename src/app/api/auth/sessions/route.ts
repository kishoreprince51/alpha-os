import { ownerGuard, currentSessionToken } from "@/lib/auth";
import { fail, handleError, ok } from "@/lib/api";
import { db } from "@/lib/db";
import { auditAuth, revokeAllForOwner } from "@/lib/auth-sessions";
import { sha256Hex } from "@/lib/auth-core";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function maskIp(value: string | null): string | null {
  if (!value) return null;
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(value)) return `${value.split(".").slice(0, 2).join(".")}.*.*`;
  if (value.includes(":")) return `${value.split(":").slice(0, 2).join(":")}:…`;
  return "recorded";
}

export async function GET() {
  const denied = await ownerGuard();
  if (denied) return denied;
  const token = await currentSessionToken();
  if (!token) return fail("UNAUTHENTICATED", "Sign in to manage sessions", 401);
  try {
    const now = new Date();
    const currentId = sha256Hex(token);
    const sessions = await db.authSession.findMany({
      where: {
        ownerKey: "singleton",
        revokedAt: null,
        expiresAt: { gt: now },
        absoluteExpiresAt: { gt: now },
      },
      orderBy: { lastSeenAt: "desc" },
      take: 25,
      select: {
        id: true,
        rememberMe: true,
        createdAt: true,
        lastSeenAt: true,
        expiresAt: true,
        userAgent: true,
        ip: true,
      },
    });
    return ok({
      sessions: sessions.map((session) => ({
        id: session.id.slice(-8),
        current: session.id === currentId,
        rememberMe: session.rememberMe,
        createdAt: session.createdAt,
        lastSeenAt: session.lastSeenAt,
        expiresAt: session.expiresAt,
        userAgent: session.userAgent?.slice(0, 120) ?? null,
        ip: maskIp(session.ip),
      })),
    }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return handleError(error);
  }
}

export async function DELETE() {
  const denied = await ownerGuard();
  if (denied) return denied;
  const token = await currentSessionToken();
  if (!token) return fail("UNAUTHENTICATED", "Sign in to manage sessions", 401);
  try {
    const revoked = await revokeAllForOwner("singleton", sha256Hex(token), "OWNER_REVOKED");
    await auditAuth("SESSIONS_REVOKED", `${revoked} other owner session(s) revoked`);
    return ok({ revoked }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return handleError(error);
  }
}
