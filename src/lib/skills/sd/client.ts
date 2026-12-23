/**
 * SKILLSDIRECTORY API CLIENT — free-plan only, quota-controlled, cached.
 *
 * Two separate documented interfaces (treated distinctly, addendum §3):
 *   1. Authenticated v1 API  — https://www.skillsdirectory.com/api/v1/*
 *      Key via SKILLSDIRECTORY_API_KEY (Authorization: Bearer, or x-api-key).
 *      Free tier: 100 req/day, reset midnight UTC, headers
 *      X-RateLimit-Remaining / X-RateLimit-Tier. Free-tier fields: basic info
 *      only (name/description/tags) — author/stars, full content and security
 *      grade are PAID fields, so an absent grade must be treated as unverified.
 *   2. Public Registry API   — https://www.skillsdirectory.com/api/registry
 *      No authentication documented; 60s response cache upstream; no enforced
 *      rate limit — we still count every registry call against the SAME
 *      shared 80/day Project Alpha ceiling and cache locally.
 *
 * Hard-blocked paid endpoints (structurally unreachable, fail closed):
 *   GET  /api/v1/skills/search (semantic search, Pro+)
 *   POST /api/v1/scan          (skill grading, Pro keys only)
 *   /api/mcp                   (MCP server, Pro members)
 *
 * The key is read from the environment at call time, never logged, never
 * returned in errors, and never exposed to the frontend. With no key, v1
 * calls fail fast with MISSING_API_KEY and callers fall back to the public
 * Registry API (the documented fallback).
 */
import { db } from "@/lib/db";
import {
  canRequest, recordCacheHit, recordFailure, reserve, setLastHeaders,
  pauseUntilReset, SdQuotaExhaustedError, type SdPurpose,
} from "./quota";

/* ── configuration (read lazily so tests can inject per call) ────────────── */

const DEFAULT_BASE = "https://www.skillsdirectory.com";

function base(): string {
  return (process.env.SD_API_BASE || DEFAULT_BASE).replace(/\/+$/, "");
}

function apiKey(): string | null {
  const k = process.env.SKILLSDIRECTORY_API_KEY;
  return k && k.trim() ? k.trim() : null;
}

/** True when the authenticated v1 API is configured. */
export function hasApiKey(): boolean {
  return apiKey() !== null;
}

/** Masked key prefix for honest status displays (never the full key). */
export function keyDisplay(): string | null {
  const k = apiKey();
  if (!k) return null;
  return `${k.slice(0, 8)}…(${k.length} chars)`;
}

/* ── hard-blocked paid endpoints (addendum §2: never call Pro features) ──── */

export const SD_PRO_BLOCKED_PATHS: readonly string[] = [
  "/api/v1/skills/search", // semantic search — Pro+
  "/api/v1/scan", // skill grading — Pro keys only
  "/api/mcp", // MCP server — Pro members
];

export class SdProEndpointError extends Error {
  code = "SD_PRO_ENDPOINT_BLOCKED";
  constructor(path: string) {
    super(`BLOCKED: ${path} is a paid (Pro/Pro+) SkillsDirectory endpoint — Project Alpha runs the free plan and must never call it.`);
    this.name = "SdProEndpointError";
  }
}

/* ── typed errors (never include the key) ────────────────────────────────── */

export class SdAuthError extends Error {
  code: string;
  constructor(code: "MISSING_API_KEY" | "INVALID_API_KEY" | "TIER_RESTRICTED", msg: string) {
    super(msg);
    this.name = "SdAuthError";
    this.code = code;
  }
}

export class SdRateLimitError extends Error {
  code = "SD_RATE_LIMIT";
  constructor(public resetAt: string) {
    super(`SKILLSDIRECTORY returned 429 RATE_LIMIT_EXCEEDED — all SkillsDirectory requests paused until ${resetAt} (no retries today).`);
    this.name = "SdRateLimitError";
  }
}

export class SdHttpError extends Error {
  constructor(public status: number, public path: string, bodySnippet: string) {
    super(`SKILLSDIRECTORY HTTP ${status} on ${path}: ${bodySnippet.slice(0, 200)}`);
    this.name = "SdHttpError";
  }
}

/* ── cache (identical GETs within TTL consume zero quota) ────────────────── */

const CACHE_TTL_MS: Record<string, number> = {
  search: 6 * 3600_000, // search results refresh at most every 6h
  detail: 24 * 3600_000, // skill details are stable for a day
  categories: 24 * 3600_000,
  registry: 6 * 3600_000,
  stats: 60_000, // usage stats: 1-minute dedupe window
};

export type SdCacheKind = keyof typeof CACHE_TTL_MS;

function cacheKey(method: string, path: string): string {
  return `${method} ${path}`;
}

async function cacheGet(key: string): Promise<{ payload: unknown; kind: string } | null> {
  const row = await db.sdCache.findUnique({ where: { key } }).catch(() => null);
  if (!row) return null;
  if (row.expiresAt.getTime() <= Date.now()) {
    await db.sdCache.delete({ where: { key } }).catch(() => undefined);
    return null;
  }
  await db.sdCache.update({ where: { key }, data: { hits: { increment: 1 } } }).catch(() => undefined);
  return { payload: JSON.parse(row.payloadJson), kind: row.endpoint };
}

async function cachePut(key: string, endpoint: string, payload: unknown): Promise<void> {
  const ttl = CACHE_TTL_MS[endpoint] ?? 3600_000;
  const body = JSON.stringify(payload).slice(0, 400_000); // bound cache size
  await db.sdCache.upsert({
    where: { key },
    create: { key, endpoint, payloadJson: body, expiresAt: new Date(Date.now() + ttl) },
    update: { payloadJson: body, cachedAt: new Date(), expiresAt: new Date(Date.now() + ttl) },
  });
}

export async function cacheStats(): Promise<{ entries: number; hits: number }> {
  const [entries, agg] = await Promise.all([
    db.sdCache.count(),
    db.sdCache.aggregate({ _sum: { hits: true } }),
  ]);
  return { entries, hits: agg._sum.hits ?? 0 };
}

export async function clearExpiredCache(): Promise<number> {
  const r = await db.sdCache.deleteMany({ where: { expiresAt: { lte: new Date() } } });
  return r.count;
}

/* ── core request path ───────────────────────────────────────────────────── */

export interface SdRequestOptions {
  purpose: SdPurpose;
  requester?: string; // which employee/agent is asking (quota ledger)
  cache?: SdCacheKind; // cache kind for GETs; undefined → no caching
  method?: "GET" | "POST";
  body?: unknown;
  auth?: "bearer" | "x-api-key" | "none"; // default: bearer when key present
  timeoutMs?: number;
  /** Purpose budget is spent: explicitly allow consuming the RESERVE pool. */
  allowReservePool?: boolean;
}

export interface SdResponse<T> {
  data: T;
  fromCache: boolean;
  rateLimitHeaders: Record<string, string>;
  requestsUsed: number; // 0 when served from cache
}

/**
 * Single choke point for every SkillsDirectory HTTP request in the system.
 * Order of operations (fail-closed):
 *   1. block paid endpoints (no quota consumed, no HTTP call);
 *   2. cache lookup (GET) — hit → recordCacheHit, zero quota;
 *   3. auth preconditions (v1 without key → SdAuthError before any spend);
 *   4. quota reservation (throws SdQuotaExhaustedError at the 80 ceiling);
 *   5. fetch with timeout + rate-limit header capture;
 *   6. 429 → recordFailure(rate429) + pauseUntilReset + throw (no retry);
 *   7. other HTTP errors → recordFailure + typed error.
 */
export async function sdRequest<T>(path: string, opts: SdRequestOptions): Promise<SdResponse<T>> {
  const method = opts.method ?? "GET";
  const requester = opts.requester ?? "SKILLS_DEV_MANAGER";

  // 1. paid endpoints are structurally unreachable
  const pathOnly = path.split("?")[0];
  if (SD_PRO_BLOCKED_PATHS.some((p) => pathOnly === p || pathOnly.startsWith(`${p}?`))) {
    throw new SdProEndpointError(pathOnly);
  }

  const key = apiKey();
  const auth = opts.auth ?? (key ? "bearer" : "none");
  const url = `${base()}${path}`;
  const cacheKind = method === "GET" ? opts.cache : undefined;
  const ck = cacheKey(method, path);

  // 2. cache first — an identical GET costs nothing
  if (cacheKind) {
    const hit = await cacheGet(ck);
    if (hit) {
      await recordCacheHit(pathOnly, requester, opts.purpose);
      return { data: hit.payload as T, fromCache: true, rateLimitHeaders: {}, requestsUsed: 0 };
    }
  }

  // 3. auth preconditions — fail fast, before spending quota.
  // Authenticated /api/v1 paths ALWAYS require a key (even if a caller asked
  // for auth "none" on them) — no network call may be made without one.
  const isV1Path = pathOnly.startsWith("/api/v1/");
  if ((isV1Path || auth !== "none") && !key) {
    await recordFailure(pathOnly, requester);
    throw new SdAuthError("MISSING_API_KEY", "SKILLSDIRECTORY_API_KEY is not configured — the authenticated /api/v1 interface cannot be used. Configure the key or use the public /api/registry fallback.");
  }

  // 4. fail fast when the day is paused/ceiling, then atomically reserve
  const can = await canRequest();
  if (!can.ok) {
    throw new SdQuotaExhaustedError(new Date(can.resetAt ?? Date.now()), `SKILLSDIRECTORY requests paused (${can.reason}) until ${can.resetAt}.`);
  }
  await reserve(opts.purpose, pathOnly, requester, { allowReservePool: opts.allowReservePool });

  // 5. fetch
  const headers: Record<string, string> = {
    Accept: "application/json",
    "User-Agent": "project-alpha-skills-lab (free-plan client)",
  };
  if (auth === "bearer" && key) headers.Authorization = `Bearer ${key}`;
  else if (auth === "x-api-key" && key) headers["x-api-key"] = key;

  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers,
      ...(opts.body != null ? { body: typeof opts.body === "string" ? opts.body : JSON.stringify(opts.body) } : {}),
      signal: AbortSignal.timeout(opts.timeoutMs ?? 15_000),
    });
  } catch (e) {
    await recordFailure(pathOnly, requester);
    throw new SdHttpError(0, pathOnly, String((e as Error)?.message ?? e).slice(0, 200));
  }

  // capture documented rate-limit headers (evidence for the usage report)
  const rl: Record<string, string> = {};
  for (const h of ["x-ratelimit-remaining", "x-ratelimit-tier", "x-ratelimit-limit"]) {
    const v = res.headers.get(h);
    if (v != null) rl[h] = v;
  }
  if (Object.keys(rl).length) await setLastHeaders(rl);

  // 6. 429: the API says the daily limit is reached — pause until reset, no retry
  if (res.status === 429) {
    await recordFailure(pathOnly, requester, { rate429: true });
    await pauseUntilReset("HTTP 429 RATE_LIMIT_EXCEEDED from SkillsDirectory");
    throw new SdRateLimitError(nextResetIso());
  }

  if (res.status === 401 || res.status === 403) {
    await recordFailure(pathOnly, requester);
    const body = await res.text().catch(() => "");
    let code = res.status === 401 ? "INVALID_API_KEY" : "TIER_RESTRICTED";
    let msg = body.slice(0, 200);
    try {
      const parsed = JSON.parse(body);
      if (parsed?.error?.code) code = parsed.error.code;
      if (parsed?.error?.message) msg = parsed.error.message;
    } catch { /* keep raw snippet */ }
    throw new SdAuthError(code as "INVALID_API_KEY" | "TIER_RESTRICTED", `SKILLSDIRECTORY auth failure (${code}): ${msg}`);
  }

  if (!res.ok) {
    await recordFailure(pathOnly, requester);
    const body = await res.text().catch(() => "");
    throw new SdHttpError(res.status, pathOnly, body);
  }

  let payload: unknown;
  const text = await res.text().catch(() => "");
  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    await recordFailure(pathOnly, requester);
    throw new SdHttpError(res.status, pathOnly, "response was not valid JSON");
  }

  // meta.requestsRemaining == 0 → the API reports exhausted quota
  const metaRemaining = (payload as any)?.meta?.requestsRemaining;
  if (metaRemaining === 0) await pauseUntilReset("meta.requestsRemaining=0");

  // 7. cache the successful GET
  if (cacheKind) await cachePut(ck, cacheKind, payload);

  return { data: payload as T, fromCache: false, rateLimitHeaders: rl, requestsUsed: 1 };
}

function nextResetIso(): string {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)).toISOString();
}

/* ── typed endpoint helpers ──────────────────────────────────────────────── */

export interface SdSkillListItem {
  slug?: string;
  name?: string;
  description?: string;
  tags?: string[];
  author?: string | { name?: string };
  stars?: number;
  verified?: boolean;
  category?: string;
  repository?: string;
  securityGrade?: string;
  securityScore?: number;
  [k: string]: unknown;
}

export interface SdSearchArgs {
  q?: string;
  category?: string;
  sort?: "recent" | "votes" | "stars";
  verified?: boolean;
  securityGrade?: string; // "A".."F" or "all" (default A — pass explicitly)
  minSecurityScore?: number;
  limit?: number; // keep small: 10–20 per addendum §2
  offset?: number;
}

function qs(args: Record<string, string | number | boolean | undefined | null>): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(args)) {
    if (v !== undefined && v !== null && v !== "") p.set(k, String(v));
  }
  const s = p.toString();
  return s ? `?${s}` : "";
}

/** GET /api/v1/skills — authenticated search (free plan, small batches). */
export async function searchSkills(args: SdSearchArgs, opts: Partial<SdRequestOptions> = {}) {
  const path = `/api/v1/skills${qs({ ...args })}`;
  return sdRequest<{ data: SdSkillListItem[]; pagination?: Record<string, number>; meta?: Record<string, unknown> }>(path, {
    purpose: "SEARCH_NEW",
    cache: "search",
    ...opts,
  });
}

/** GET /api/v1/skills/{slug} — authenticated skill detail. */
export async function getSkill(slug: string, opts: Partial<SdRequestOptions> = {}) {
  return sdRequest<{ data: SdSkillListItem }>(`/api/v1/skills/${encodeURIComponent(slug)}`, {
    purpose: "DETAILS",
    cache: "detail",
    ...opts,
  });
}

/** GET /api/v1/categories — authenticated category list. */
export async function getCategories(opts: Partial<SdRequestOptions> = {}) {
  return sdRequest<{ data: Array<{ slug?: string; name?: string; [k: string]: unknown }> }>(`/api/v1/categories`, {
    purpose: "OPS",
    cache: "categories",
    ...opts,
  });
}

/** GET /api/v1/stats — key usage statistics (7-day history). */
export async function getUsageStats(opts: Partial<SdRequestOptions> = {}) {
  return sdRequest<{ data: { key?: Record<string, unknown>; usage?: Record<string, number>; history?: Array<{ date: string; requests: number }> } }>(`/api/v1/stats`, {
    purpose: "OPS",
    cache: "stats",
    ...opts,
  });
}

/* ── public Registry API (no auth; same shared ceiling) ──────────────────── */

export interface SdRegistryItem {
  name?: string;
  slug?: string;
  description?: string;
  repository?: string; // owner/repo
  category?: string;
  author?: string | { name?: string; url?: string };
  stars?: number;
  verified?: boolean;
  tags?: string[];
  github?: { stars?: number; forks?: number; license?: string };
  worksWith?: string[];
  requiresTools?: string[] | null;
  [k: string]: unknown;
}

/** GET /api/registry — public search (documented fallback + extra source). */
export async function registrySearch(args: { q?: string; category?: string; sort?: "votes" | "recent" | "stars"; limit?: number; offset?: number }, opts: Partial<SdRequestOptions> = {}) {
  const path = `/api/registry${qs({ ...args })}`;
  return sdRequest<{ registry: string; version: string; skills: SdRegistryItem[]; pagination?: Record<string, unknown> }>(path, {
    purpose: "SEARCH_NEW",
    cache: "registry",
    auth: "none",
    ...opts,
  });
}

/** GET /api/registry/{slug} — public detail (license, worksWith, requiresTools). */
export async function registrySkill(slug: string, opts: Partial<SdRequestOptions> = {}) {
  return sdRequest<{ registry: string; version: string; skill: SdRegistryItem }>(`/api/registry/${encodeURIComponent(slug)}`, {
    purpose: "DETAILS",
    cache: "detail",
    auth: "none",
    ...opts,
  });
}

/**
 * Honest configuration status for the dashboard/report. Contains no secret
 * material — only whether a key exists and its masked length.
 */
export function clientStatus() {
  return {
    base: base(),
    hasKey: hasApiKey(),
    keyMasked: keyDisplay(),
    proBlockedPaths: SD_PRO_BLOCKED_PATHS,
    mode: hasApiKey() ? "V1_PLUS_REGISTRY" : "REGISTRY_FALLBACK",
  };
}
