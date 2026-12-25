/**
 * Owner authentication glue for Next.js route handlers (Node runtime).
 *
 * Enforcement model (defence in depth):
 *   1. src/proxy.ts (edge)   — verifies the signed session cookie statelessly
 *      and redirects pages / 401s APIs when it is missing. Cheap, covers every
 *      route at once, never depends on the frontend.
 *   2. ownerGuard() (here)   — re-checks the session in the DATABASE on every
 *      protected route: revocation, sliding expiry, absolute cap. This is what
 *      makes logout and password changes effective immediately, and it keeps
 *      working even if AUTH_SESSION_SECRET is not configured (then the proxy
 *      cannot pre-gate, but the critical APIs below are still protected).
 *
 * Dev bypass: AUTH_DEV_BYPASS=1 (non-production only) makes the proxy attach
 * `x-alpha-dev-bypass: 1` AFTER verifying the request is loopback. The header
 * is stripped from incoming requests first, so it cannot be spoofed from a
 * browser. ownerGuard() trusts it only when the env flag is on.
 */
import { cookies, headers } from "next/headers";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import {
  SESSION_COOKIE,
  devBypassEnabled,
  sessionSecret,
  parseSessionValue,
  parseCookieHeader,
  clientIpFromHeaders,
  isLoopbackIp,
} from "./auth-config";
import { signSessionValue, verifySessionValue, timingSafeEqualString } from "./auth-core";
import { authenticateToken, countActiveSessions } from "./auth-sessions";

function deny(status: number, code: string, detail: string): NextResponse {
  return NextResponse.json(
    { ok: false, error: code, detail },
    { status, headers: { "cache-control": "no-store" } },
  );
}

export function secureCookies(): boolean {
  return process.env.NODE_ENV === "production" || process.env.COOKIE_SECURE === "1";
}

function cookieAttributes(maxAgeSec?: number) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: secureCookies(),
    path: "/",
    ...(maxAgeSec === undefined ? {} : { maxAge: maxAgeSec }),
  };
}

/** Set the signed session cookie (HttpOnly, SameSite=Lax, Secure in production). */
export async function setSessionCookie(token: string, expiresAt: Date, rememberMe = true): Promise<void> {
  const store = await cookies();
  const secret = sessionSecret();
  const expSeconds = Math.floor(expiresAt.getTime() / 1000);
  const maxAge = rememberMe ? Math.max(60, expSeconds - Math.floor(Date.now() / 1000)) : undefined;
  store.set(SESSION_COOKIE, signSessionValue(token, expSeconds, secret), cookieAttributes(maxAge));
}

export async function clearSessionCookie(): Promise<void> {
  const store = await cookies();
  store.set(SESSION_COOKIE, "", cookieAttributes(0));
}

/** Raw session token from the request cookies (or null). */
export async function currentSessionToken(): Promise<string | null> {
  const store = await cookies();
  const raw = store.get(SESSION_COOKIE)?.value;
  if (!raw) return null;
  return parseSessionValue(raw).token;
}

export function devBypassActiveOn(h: Headers): boolean {
  return devBypassEnabled() && h.get("x-alpha-dev-bypass") === "1";
}

/**
 * Route-level authorization. Returns null when the request is authenticated,
 * otherwise a ready-to-return 401 NextResponse.
 *
 *   const denied = await ownerGuard();
 *   if (denied) return denied;
 */
export async function ownerGuard(): Promise<NextResponse | null> {
  const h = await headers();
  if (devBypassActiveOn(h)) return null;

  const store = await cookies();
  const raw = store.get(SESSION_COOKIE)?.value;
  if (!raw) return deny(401, "UNAUTHENTICATED", "Sign in to continue");

  const secret = sessionSecret();
  if (secret && !verifySessionValue(raw, secret)) {
    return deny(401, "UNAUTHENTICATED", "Session signature invalid — sign in again");
  }

  const parsed = parseSessionValue(raw);
  const auth = await authenticateToken(parsed.token);
  if (!auth) return deny(401, "SESSION_EXPIRED", "Session expired — sign in again");

  // Keep active users signed in: refresh the cookie when it is within 24h of
  // expiry (signature expiry and cookie max-age move together).
  if (parsed.expSeconds && parsed.expSeconds * 1000 - Date.now() < 24 * 60 * 60 * 1000) {
    await setSessionCookie(parsed.token, auth.expiresAt, auth.rememberMe).catch(() => {});
  }
  return null;
}

/** True when the request may call the read-only Market Data MCP endpoint. */
export async function mcpAuthorized(req: Request): Promise<{ ok: true } | { ok: false; reason: string }> {
  const expected = process.env.MCP_API_TOKEN?.trim();
  const authz = req.headers.get("authorization");
  if (expected && authz?.startsWith("Bearer ")) {
    const presented = authz.slice(7).trim();
    if (presented && timingSafeEqualString(presented, expected)) return { ok: true };
  }

  const rawCookie = parseCookieHeader(req.headers.get("cookie"), SESSION_COOKIE);
  if (rawCookie) {
    const secret = sessionSecret();
    const parsed = parseSessionValue(rawCookie);
    if (parsed.token && (!secret || verifySessionValue(rawCookie, secret))) {
      const auth = await authenticateToken(parsed.token).catch(() => null);
      if (auth) return { ok: true };
    }
  }

  if (!expected) {
    // No MCP token configured: allow only a local development request. Next's
    // proxy attaches x-forwarded-for even for loopback clients, so a loopback
    // address counts as local. Production requires MCP_API_TOKEN.
    const forwarded = clientIpFromHeaders(req.headers);
    const local = (!forwarded || isLoopbackIp(forwarded)) && process.env.NODE_ENV !== "production";
    if (local) return { ok: true };
    return { ok: false, reason: "MCP_API_TOKEN is not configured — remote MCP access is refused" };
  }
  return { ok: false, reason: "A valid Bearer token or owner session is required" };
}

/** Real auth status for /api/health — never inferred from env alone. */
export async function authHealth(): Promise<{
  status: "UP" | "DEGRADED" | "DOWN" | "NOT_CONFIGURED";
  operational: boolean;
  error?: string | null;
  configured: boolean;
  devBypass: boolean;
  ownerExists: boolean | null;
  activeSessions: number | null;
}> {
  const configured = !!sessionSecret();
  let ownerExists: boolean | null = null;
  let activeSessions: number | null = null;
  try {
    ownerExists = (await db.owner.count()) > 0;
    activeSessions = await countActiveSessions();
  } catch {
    /* database not ready — reported below */
  }
  if (!configured) {
    return {
      status: "DEGRADED",
      operational: true,
      error: "AUTH_SESSION_SECRET missing — page gating disabled; run setup.ps1 (critical APIs still check sessions in the database)",
      configured: false,
      devBypass: devBypassEnabled(),
      ownerExists,
      activeSessions,
    };
  }
  if (ownerExists === false) {
    return {
      status: "DEGRADED",
      operational: true,
      error: "Owner initialization is required at /setup",
      configured: true,
      devBypass: devBypassEnabled(),
      ownerExists,
      activeSessions,
    };
  }
  return {
    status: ownerExists === null ? "DEGRADED" : "UP",
    operational: true,
    error: ownerExists === null ? "owner table unavailable (database not migrated?)" : null,
    configured: true,
    devBypass: devBypassEnabled(),
    ownerExists,
    activeSessions,
  };
}
