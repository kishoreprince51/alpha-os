/**
 * SKILLSDIRECTORY SHARED QUOTA CONTROLLER — the single rate-limit authority
 * for the whole Project Alpha OS (prompt addendum §2 "Mandatory rate-limit
 * protection").
 *
 * Facts (verified against https://www.skillsdirectory.com/api-docs, 2026-11-29):
 *   - Free plan: 100 requests/day, $0, resets daily at midnight UTC.
 *   - Response headers: X-RateLimit-Remaining, X-RateLimit-Tier.
 *   - 429 = RATE_LIMIT_EXCEEDED (daily limit reached).
 *
 * Project Alpha internal policy (stricter than the provider):
 *   - System-wide ceiling: 80 requests per UTC day — SHARED by every
 *     employee/agent through this controller. No per-employee allocation.
 *   - 20 requests of the documented 100 stay reserved (never used).
 *   - Planning budgets per purpose (soft guidance; hard cap is the total 80).
 *   - One atomic reservation = one quota unit. The counter lives in the
 *     SdQuotaDay SQLite row (one row per UTC date) so it survives restarts,
 *     and every mutation happens inside a serialised critical section, so
 *     concurrent employees cannot oversubscribe the day.
 *   - On HTTP 429 the controller PAUSES all SkillsDirectory traffic until the
 *     next documented reset (midnight UTC) and never retries the failed call.
 *
 * Nothing in this module knows about trading, secrets or risk — and it never
 * touches them.
 */
import { db } from "@/lib/db";

/* ── constants (documented + policy) ─────────────────────────────────────── */

/** Provider-documented free allowance per UTC day. */
export const SD_DOCUMENTED_DAILY_LIMIT = 100;
/** Project Alpha system-wide hard ceiling (documented − 20 reserved). */
export const SD_INTERNAL_CEILING = 80;
/** Requests that must stay unused every day (reserved capacity). */
export const SD_RESERVED_UNUSED = SD_DOCUMENTED_DAILY_LIMIT - SD_INTERNAL_CEILING;

/**
 * Planning budget per purpose (prompt addendum §2 "Request allocation").
 * Purpose budgets are soft guards — exceeding one requires explicitly
 * consuming the RESERVE pool; the total-80 hard cap is enforced separately
 * on every reservation.
 */
export const SD_PURPOSE_BUDGETS = {
  SEARCH_NEW: 35, // search for new skills by employee/department
  DETAILS: 20, // retrieve promising skill details
  VERIFY: 10, // verify selected candidates and updates
  OPS: 5, // usage checks and operational requests
  RESERVE: 10, // additional research reserve
} as const;

export type SdPurpose = keyof typeof SD_PURPOSE_BUDGETS;

export const SD_PURPOSES = Object.keys(SD_PURPOSE_BUDGETS) as SdPurpose[];

/** Env override may only LOWER the ceiling — never above 80 (fail safe). */
function internalCeiling(): number {
  const raw = process.env.SD_DAILY_CEILING;
  if (!raw) return SD_INTERNAL_CEILING;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return SD_INTERNAL_CEILING;
  return Math.min(Math.floor(n), SD_INTERNAL_CEILING);
}

/* ── UTC day bookkeeping ─────────────────────────────────────────────────── */

/** UTC date (YYYY-MM-DD) for a timestamp — the quota day key. */
export function utcDateKey(d: Date = new Date()): string {
  return d.toISOString().slice(0, 10);
}

/** Next documented reset: midnight UTC of the following day. */
export function nextUtcReset(d: Date = new Date()): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1, 0, 0, 0, 0));
}

/* ── errors ──────────────────────────────────────────────────────────────── */

export class SdQuotaExhaustedError extends Error {
  code = "SD_QUOTA_EXHAUSTED";
  constructor(public resetAt: Date, msg?: string) {
    super(msg ?? `SKILLSDIRECTORY daily ceiling reached — paused until ${resetAt.toISOString()} (midnight UTC). No further requests today.`);
    this.name = "SdQuotaExhaustedError";
  }
}

export class SdPurposeBudgetError extends Error {
  code = "SD_PURPOSE_BUDGET";
  constructor(public purpose: SdPurpose, public budget: number) {
    super(`SKILLSDIRECTORY planning budget for ${purpose} spent (${budget}/day); total ceiling still enforced separately.`);
    this.name = "SdPurposeBudgetError";
  }
}

/* ── ledger row helpers ──────────────────────────────────────────────────── */

export interface SdLedger {
  date: string;
  used: number;
  cacheHits: number;
  errors: number;
  rate429s: number;
  pausedUntil: Date | null;
  byEndpoint: Record<string, number>;
  byEmployee: Record<string, number>;
  byPurpose: Record<string, number>;
  lastHeaders: Record<string, string>;
  ceiling: number;
  documentedLimit: number;
  reservedUnused: number;
  remainingToCeiling: number;
  resetAt: string;
}

function j<T>(s: string | null | undefined, fb: T): T {
  try { return s ? (JSON.parse(s) as T) : fb; } catch { return fb; }
}

function bump(obj: Record<string, number>, key: string, n = 1): void {
  obj[key] = (obj[key] ?? 0) + n;
}

async function loadRow(date: string) {
  return db.sdQuotaDay.findUnique({ where: { date } });
}

async function ensureRow(date: string) {
  return db.sdQuotaDay.upsert({ where: { date }, create: { date }, update: {} });
}

/* ── serialised critical section (single-process atomicity) ──────────────── */
/* SQLite has one writer at a time; the promise chain serialises reservations
 * within the process so a read-modify-write can never interleave. Concurrent
 * callers all funnel through reserve(), never writing the counter directly. */
let chain: Promise<unknown> = Promise.resolve();
function serialised<T>(fn: () => Promise<T>): Promise<T> {
  const next = chain.then(fn, fn);
  chain = next.catch(() => undefined);
  return next;
}

function countPurpose(byPurposeJson: string, purpose: SdPurpose): number {
  return j<Record<string, number>>(byPurposeJson, {})[purpose] ?? 0;
}

/**
 * Atomically reserve `n` request(s) on today's shared ledger.
 * Throws SdQuotaExhaustedError when the day is paused (429/ceiling) or when
 * the reservation would push usage past the internal ceiling.
 * Throws SdPurposeBudgetError when the purpose's planning budget is spent
 * (unless `allowReservePool` — the caller explicitly accepts consuming the
 * RESERVE pool, which is still capped by the total ceiling).
 */
export async function reserve(
  purpose: SdPurpose,
  endpoint: string,
  requester: string,
  opts: { n?: number; allowReservePool?: boolean; purposeBudgets?: Partial<Record<SdPurpose, number>> } = {},
): Promise<{ used: number; remainingToCeiling: number; resetAt: Date }> {
  const n = Math.max(1, opts.n ?? 1);
  return serialised(async () => {
    const now = new Date();
    const date = utcDateKey(now);
    const resetAt = nextUtcReset(now);
    let row = await ensureRow(date);

    // 429/ceiling pause: refuse until the documented reset.
    if (row.pausedUntil && row.pausedUntil.getTime() > now.getTime()) {
      throw new SdQuotaExhaustedError(row.pausedUntil);
    }

    const ceiling = internalCeiling();
    if (row.used + n > ceiling) {
      // hard stop + pause for the rest of the UTC day
      await db.sdQuotaDay.update({ where: { date }, data: { pausedUntil: resetAt } });
      throw new SdQuotaExhaustedError(resetAt, `SKILLSDIRECTORY ceiling ${ceiling}/day would be exceeded (${row.used} used, ${n} requested) — paused until ${resetAt.toISOString()}.`);
    }

    // purpose planning budget (soft): over-budget requires the reserve pool
    const budgets = { ...SD_PURPOSE_BUDGETS, ...(opts.purposeBudgets ?? {}) } as Record<SdPurpose, number>;
    if (purpose !== "RESERVE" && countPurpose(row.byPurposeJson, purpose) + n > budgets[purpose]) {
      if (!opts.allowReservePool) throw new SdPurposeBudgetError(purpose, budgets[purpose]);
    }

    const byEndpoint = j<Record<string, number>>(row.byEndpointJson, {});
    const byEmployee = j<Record<string, number>>(row.byEmployeeJson, {});
    const byPurpose = j<Record<string, number>>(row.byPurposeJson, {});
    bump(byEndpoint, endpoint, n);
    bump(byEmployee, requester, n);
    bump(byPurpose, purpose, n);

    row = await db.sdQuotaDay.update({
      where: { date },
      data: {
        used: { increment: n },
        byEndpointJson: JSON.stringify(byEndpoint),
        byEmployeeJson: JSON.stringify(byEmployee),
        byPurposeJson: JSON.stringify(byPurpose),
      },
    });
    return { used: row.used, remainingToCeiling: ceiling - row.used, resetAt };
  });
}

/** Record a failed request (HTTP error, network error, parse error). */
export async function recordFailure(endpoint: string, requester: string, opts: { rate429?: boolean } = {}): Promise<void> {
  await serialised(async () => {
    const now = new Date();
    const date = utcDateKey(now);
    const row = await ensureRow(date);
    const byEndpoint = j<Record<string, number>>(row.byEndpointJson, {});
    const byEmployee = j<Record<string, number>>(row.byEmployeeJson, {});
    bump(byEndpoint, endpoint);
    bump(byEmployee, requester);
    await db.sdQuotaDay.update({
      where: { date },
      data: {
        errors: { increment: 1 },
        ...(opts.rate429 ? { rate429s: { increment: 1 }, pausedUntil: nextUtcReset(now) } : {}),
        byEndpointJson: JSON.stringify(byEndpoint),
        byEmployeeJson: JSON.stringify(byEmployee),
      },
    });
  });
}

/** Record a cache hit (a served-from-cache response consumes zero quota). */
export async function recordCacheHit(endpoint: string, requester: string, purpose: SdPurpose): Promise<void> {
  await serialised(async () => {
    const date = utcDateKey();
    const row = await ensureRow(date);
    const byEndpoint = j<Record<string, number>>(row.byEndpointJson, {});
    const byEmployee = j<Record<string, number>>(row.byEmployeeJson, {});
    const byPurpose = j<Record<string, number>>(row.byPurposeJson, {});
    bump(byEndpoint, endpoint);
    bump(byEmployee, requester);
    bump(byPurpose, purpose);
    await db.sdQuotaDay.update({
      where: { date },
      data: { cacheHits: { increment: 1 }, byEndpointJson: JSON.stringify(byEndpoint), byEmployeeJson: JSON.stringify(byEmployee), byPurposeJson: JSON.stringify(byPurpose) },
    });
  });
}

/** Store the last observed X-RateLimit-* headers (evidence, never secrets). */
export async function setLastHeaders(headers: Record<string, string>): Promise<void> {
  await serialised(async () => {
    const date = utcDateKey();
    await ensureRow(date);
    await db.sdQuotaDay.update({ where: { date }, data: { lastHeadersJson: JSON.stringify(headers).slice(0, 2000) } });
  });
}

/**
 * Can a request be made right now? (Non-throwing check used by the client to
 * fail fast.) Does NOT reserve — reserve() is the only allocation path.
 */
export async function canRequest(): Promise<{ ok: boolean; reason?: string; resetAt?: string }> {
  const row = await loadRow(utcDateKey());
  const now = new Date();
  if (row?.pausedUntil && row.pausedUntil.getTime() > now.getTime()) {
    return { ok: false, reason: row.used >= internalCeiling() ? "CEILING_REACHED" : "PAUSED_429", resetAt: row.pausedUntil.toISOString() };
  }
  if ((row?.used ?? 0) >= internalCeiling()) {
    return { ok: false, reason: "CEILING_REACHED", resetAt: nextUtcReset().toISOString() };
  }
  return { ok: true };
}

/** Explicit pause (used when the API itself reports exhausted quota). */
export async function pauseUntilReset(reason: string): Promise<void> {
  await serialised(async () => {
    const date = utcDateKey();
    await ensureRow(date);
    await db.sdQuotaDay.update({ where: { date }, data: { pausedUntil: nextUtcReset() } });
  });
  console.warn(`[sd-quota] paused until next UTC reset: ${reason}`);
}

/* ── status / reporting ──────────────────────────────────────────────────── */

/** Full quota status for a UTC day (dashboard + api_usage_and_quota_report). */
export async function quotaStatus(d: Date = new Date()): Promise<SdLedger> {
  const date = utcDateKey(d);
  const row = await loadRow(date);
  const ceiling = internalCeiling();
  const used = row?.used ?? 0;
  return {
    date,
    used,
    cacheHits: row?.cacheHits ?? 0,
    errors: row?.errors ?? 0,
    rate429s: row?.rate429s ?? 0,
    pausedUntil: row?.pausedUntil ?? null,
    byEndpoint: j(row?.byEndpointJson, {}),
    byEmployee: j(row?.byEmployeeJson, {}),
    byPurpose: j(row?.byPurposeJson, {}),
    lastHeaders: j(row?.lastHeadersJson, {}),
    ceiling,
    documentedLimit: SD_DOCUMENTED_DAILY_LIMIT,
    reservedUnused: SD_DOCUMENTED_DAILY_LIMIT - ceiling,
    remainingToCeiling: Math.max(0, ceiling - used),
    resetAt: nextUtcReset(d).toISOString(),
  };
}

/** Recent daily ledgers for trend reporting. */
export async function quotaHistory(days = 14): Promise<SdLedger[]> {
  const out: SdLedger[] = [];
  for (let i = 0; i < days; i++) {
    out.push(await quotaStatus(new Date(Date.now() - i * 86400_000)));
  }
  return out;
}

/* ── test helper ─────────────────────────────────────────────────────────── */
/** Deletes ledger rows + cache. Used ONLY by the test suite to isolate runs. */
export async function _resetForTests(): Promise<void> {
  await db.sdCache.deleteMany({});
  await db.sdQuotaDay.deleteMany({});
}
