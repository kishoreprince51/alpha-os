/**
 * POLITE RATE LIMITER + HTTP CLIENT for provider adapters.
 *
 * Every outbound request goes through here so the department can guarantee:
 * per-provider minimum intervals, honest user-agent identification, bounded
 * timeouts, 429/5xx backoff with a bounded retry budget, and full telemetry
 * into MarketDataFeedEvent (powering the API & Connection Monitor).
 *
 * We do NOT evade provider rate limits — we respect them, and record when we
 * hit them.
 */
import { db } from "@/lib/db";
import type { FeedEventKind } from "./types";

const UA = "ProjectAlpha-MarketDataDept/1.0 (polite research client; contact via app settings)";

interface ProviderState {
  lastRequestAt: number;
  minIntervalMs: number;
  inflight: Promise<unknown> | null;
  backoffUntil: number;
  consecutive429: number;
}

const G = globalThis as unknown as { __mdProviderState?: Map<string, ProviderState> };
const states: Map<string, ProviderState> = (G.__mdProviderState ??= new Map());

function stateFor(provider: string, minIntervalMs: number): ProviderState {
  let s = states.get(provider);
  if (!s) {
    s = { lastRequestAt: 0, minIntervalMs, inflight: null, backoffUntil: 0, consecutive429: 0 };
    states.set(provider, s);
  }
  return s;
}

export async function recordFeedEvent(
  sourceId: string, kind: FeedEventKind, opts: { endpoint?: string; status?: number | null; latencyMs?: number | null; detail?: string | null } = {},
): Promise<void> {
  try {
    await db.marketDataFeedEvent.create({
      data: {
        sourceId, kind,
        endpoint: opts.endpoint?.slice(0, 300) ?? null,
        status: opts.status ?? null,
        latencyMs: opts.latencyMs != null ? Math.round(opts.latencyMs) : null,
        detail: opts.detail?.slice(0, 400) ?? null,
      },
    });
  } catch {
    /* telemetry must never break the pipeline */
  }
}

export function providerInterval(provider: string): number {
  return stateFor(provider, defaultInterval(provider)).minIntervalMs;
}

function defaultInterval(provider: string): number {
  switch (provider) {
    case "NSE_MCP_CM":
    case "NSE_MCP_BH":
      return 1100; // ≤ 1 req/s per NSE MCP guidance
    case "TEJHQ":
      return 350; // keyless edge limit ~100 req/10s — stay well under
    case "YAHOO":
      return 1500; // unlicensed endpoint — extra polite
    default:
      return 1000;
  }
}

function sleep(ms: number): Promise<void> { return new Promise((r) => setTimeout(r, ms)); }

export interface FetchOpts {
  method?: "GET" | "POST";
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
  /** bounded retries for 429/5xx (default 1 retry — we back off, we don't hammer) */
  retries?: number;
}

export class ProviderHttpError extends Error {
  status: number;
  body: string;
  constructor(status: number, body: string, provider: string) {
    super(`HTTP ${status} from ${provider}`);
    this.status = status;
    this.body = body.slice(0, 500);
  }
}

/**
 * Polite fetch: enforces min-interval spacing, records telemetry, retries
 * only on 429/5xx with exponential backoff (bounded).
 */
export async function politeFetch(
  provider: string,
  url: string,
  opts: FetchOpts = {},
): Promise<{ status: number; json: any; text: string; latencyMs: number }> {
  const st = stateFor(provider, defaultInterval(provider));
  const retries = opts.retries ?? 1;

  let attempt = 0;
  for (;;) {
    // backoff gate (set after a 429)
    if (st.backoffUntil > Date.now()) await sleep(st.backoffUntil - Date.now());
    // min-interval spacing
    const since = Date.now() - st.lastRequestAt;
    if (since < st.minIntervalMs) await sleep(st.minIntervalMs - since);
    st.lastRequestAt = Date.now();

    const t0 = Date.now();
    let res: Response;
    try {
      res = await fetch(url, {
        method: opts.method ?? "GET",
        headers: { "User-Agent": UA, ...(opts.headers ?? {}) },
        body: opts.body,
        signal: AbortSignal.timeout(opts.timeoutMs ?? 20_000),
      });
    } catch (e: any) {
      const latencyMs = Date.now() - t0;
      const isTimeout = e?.name === "TimeoutError" || e?.name === "AbortError";
      await recordFeedEvent(provider, isTimeout ? "TIMEOUT" : "REQUEST_ERROR", {
        endpoint: url, latencyMs, detail: String(e?.message ?? e).slice(0, 200),
      });
      throw e;
    }
    const latencyMs = Date.now() - t0;
    const text = await res.text();

    if (res.status === 429 || res.status >= 500) {
      st.consecutive429 += res.status === 429 ? 1 : 0;
      await recordFeedEvent(provider, res.status === 429 ? "RATE_LIMITED" : "REQUEST_ERROR", {
        endpoint: url, status: res.status, latencyMs, detail: `attempt ${attempt + 1}`,
      });
      if (attempt < retries) {
        attempt++;
        const backoffMs = Math.min(60_000, 2000 * 2 ** (attempt - 1)) * (res.status === 429 ? 2 : 1);
        st.backoffUntil = Date.now() + backoffMs;
        continue; // bounded retry with backoff
      }
      throw new ProviderHttpError(res.status, text, provider);
    }

    if (!res.ok) {
      await recordFeedEvent(provider, "REQUEST_ERROR", { endpoint: url, status: res.status, latencyMs });
      throw new ProviderHttpError(res.status, text, provider);
    }

    if (res.ok) st.consecutive429 = Math.max(0, st.consecutive429 - 1);
    await recordFeedEvent(provider, "REQUEST_OK", { endpoint: url, status: res.status, latencyMs });
    let json: any = null;
    try { json = JSON.parse(text); } catch { json = null; }
    return { status: res.status, json, text, latencyMs };
  }
}
