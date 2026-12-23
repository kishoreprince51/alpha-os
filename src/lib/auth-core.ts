/**
 * Owner credential + session-token cryptography (Node runtime only).
 *
 * Password hashing: scrypt (Node built-in, no dependency) with N=2^15, r=8,
 * p=1 — OWASP's recommended interactive-workload parameter set (~33 MB memory,
 * deliberately slow). Salt is 16 random bytes; the stored string is
 * `scrypt$N$r$p$saltHex$derivedHex`. Verification is constant-time.
 *
 * Session tokens: 256-bit opaque values. Only their SHA-256 is persisted
 * (AuthSession.id), so a leaked database cannot be replayed as a session.
 *
 * Cookie signing: `token.expSeconds.hmac` — HMAC-SHA256 over `token.exp`
 * with AUTH_SESSION_SECRET, so the edge proxy can verify without a DB round
 * trip while the server still enforces revocation on every protected call.
 */
import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { parseSessionValue, SESSION_ABSOLUTE_MS } from "./auth-config";

export const SCRYPT_PARAMS = { N: 32768, r: 8, p: 1, keylen: 64, maxmem: 64 * 1024 * 1024 } as const;

/** Normalize a password before hashing (stable across keyboards/IMEs). */
function normalizePassword(password: string): string {
  return password.normalize("NFKC");
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const derived = scryptSync(normalizePassword(password), salt, SCRYPT_PARAMS.keylen, {
    N: SCRYPT_PARAMS.N,
    r: SCRYPT_PARAMS.r,
    p: SCRYPT_PARAMS.p,
    maxmem: SCRYPT_PARAMS.maxmem,
  });
  return `scrypt$${SCRYPT_PARAMS.N}$${SCRYPT_PARAMS.r}$${SCRYPT_PARAMS.p}$${salt.toString("hex")}$${derived.toString("hex")}`;
}

/** Constant-time verification; returns false for malformed hashes (never throws). */
export function verifyPassword(password: string, stored: string): boolean {
  try {
    const parts = String(stored).split("$");
    if (parts.length !== 6 || parts[0] !== "scrypt") return false;
    const N = Number(parts[1]);
    const r = Number(parts[2]);
    const p = Number(parts[3]);
    if (!Number.isInteger(N) || !Number.isInteger(r) || !Number.isInteger(p)) return false;
    if (N < 2 || N > 2 ** 20 || r < 1 || r > 32 || p < 1 || p > 16) return false;
    const salt = Buffer.from(parts[4] ?? "", "hex");
    const expected = Buffer.from(parts[5] ?? "", "hex");
    if (salt.length < 8 || expected.length < 16) return false;
    const derived = scryptSync(normalizePassword(password), salt, expected.length, {
      N,
      r,
      p,
      maxmem: Math.max(SCRYPT_PARAMS.maxmem, 128 * N * r * 2),
    });
    return derived.length === expected.length && timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

/** Owner password policy — a financial app deserves more than "password1". */
export function validatePasswordPolicy(pw: unknown): { ok: true } | { ok: false; reason: string } {
  if (typeof pw !== "string") return { ok: false, reason: "Password is required" };
  if (pw.length < 12) return { ok: false, reason: "Password must be at least 12 characters" };
  if (pw.length > 128) return { ok: false, reason: "Password must be at most 128 characters" };
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(pw)).length;
  if (classes < 3) return { ok: false, reason: "Use at least 3 of: lowercase, uppercase, digits, symbols" };
  if (/^(.)\1*$/.test(pw)) return { ok: false, reason: "Password cannot be a single repeated character" };
  return { ok: true };
}

export function newSessionToken(): string {
  return randomBytes(32).toString("base64url");
}

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

/** Sign a session cookie value. Without a secret the bare token is returned
 *  (DB-only auth — the proxy cannot gate pages, but protected APIs still check
 *  the session in the database). */
export function signSessionValue(token: string, expSeconds: number, secret: string | null): string {
  if (!secret) return token;
  const mac = createHmac("sha256", secret).update(`${token}.${expSeconds}`).digest("base64url");
  return `${token}.${expSeconds}.${mac}`;
}

/** Constant-time signature + expiry check (Node runtime). */
export function verifySessionValue(raw: string, secret: string, nowMs = Date.now()): boolean {
  const parsed = parseSessionValue(raw);
  if (!parsed.expSeconds) return false;
  const expMs = parsed.expSeconds * 1000;
  if (expMs <= nowMs) return false;
  if (expMs > nowMs + SESSION_ABSOLUTE_MS + 60_000) return false;
  const expected = createHmac("sha256", secret).update(`${parsed.token}.${parsed.expSeconds}`).digest("base64url");
  return timingSafeEqualString(raw.slice(raw.lastIndexOf(".") + 1), expected);
}

export function timingSafeEqualString(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ba.length !== bb.length) return false;
  return timingSafeEqual(ba, bb);
}

/**
 * In-memory attempt limiter for login/setup endpoints.
 * Bounded map, window-based, per process. Enough for a single-writer local app;
 * AuthEvent rows additionally record RATE_LIMITED for the audit trail.
 */
export class AttemptLimiter {
  private map = new Map<string, { count: number; resetAt: number }>();
  constructor(
    private maxAttempts: number,
    private windowMs: number,
  ) {}

  private entry(key: string): { count: number; resetAt: number } {
    const now = Date.now();
    let e = this.map.get(key);
    if (!e || now >= e.resetAt) {
      e = { count: 0, resetAt: now + this.windowMs };
      this.map.set(key, e);
      // keep the map bounded: drop stale entries opportunistically
      if (this.map.size > 1000) {
        for (const [k, v] of this.map) if (now >= v.resetAt) this.map.delete(k);
      }
    }
    return e;
  }

  check(key: string): { allowed: boolean; retryAfterSec: number } {
    const e = this.entry(key);
    if (e.count >= this.maxAttempts) {
      return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((e.resetAt - Date.now()) / 1000)) };
    }
    return { allowed: true, retryAfterSec: 0 };
  }

  recordFailure(key: string): void {
    this.entry(key).count += 1;
  }

  reset(key: string): void {
    this.map.delete(key);
  }
}

export const loginLimiter = new AttemptLimiter(8, 15 * 60_000);
export const setupLimiter = new AttemptLimiter(5, 15 * 60_000);
export const passwordLimiter = new AttemptLimiter(6, 15 * 60_000);
