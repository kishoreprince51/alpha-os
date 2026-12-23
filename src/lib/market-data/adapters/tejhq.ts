/**
 * TejHQ HISTORICAL ADAPTER — the department's primary RESEARCH_EOD source.
 *
 * Two access paths, both free and unauthenticated:
 *  1. Keyless REST: https://api.tejhq.dev/v1/ohlcv/nse/{SYMBOL}?from=&to=
 *     (verified live 2026-11-12: real OHLCV rows)
 *  2. HuggingFace dataset tejhq/indian-markets (Parquet snapshot, NSE EOD
 *     from 2010-01-04, BSE from 2024-07-08; corporate actions; delivery;
 *     adjusted prices; symbol history).
 *
 * Permission: personal/research use of exchange-derived data — may feed
 * research evidence and backtests; never redistribution.
 */
import type { AdapterCapability, CanonicalBar } from "../types";
import { resolveEnabled, type MdConfig } from "../config";
import { politeFetch } from "../http";
import { normaliseTejhqBars } from "../normalise";

export const TEJHQ_CAPABILITY: AdapterCapability = {
  id: "TEJHQ",
  name: "TejHQ Indian Markets (tej-bazaar)",
  category: "FREE_DATASET",
  adapterFile: "src/lib/market-data/adapters/tejhq.ts",
  transport: ["REST"],
  exchanges: ["NSE", "BSE"],
  dataTypes: ["CANDLE", "CORPORATE_ACTION"],
  latencyClass: "EOD",
  historicalDepth: "NSE from 2010-01-04; BSE from 2024-07-08; same-day publish ~18:30 IST",
  authRequired: false,
  isFree: true,
  requiresOwnerApproval: false,
  permissionCategory: "RESEARCH_EOD",
  rateLimitNote: "keyless edge ~100 req/10s — adapter stays well under with ≥350ms spacing",
  docsUrl: "https://huggingface.co/datasets/tejhq/indian-markets",
  licenceNote: "Exchange-derived data, free for personal and research use; no redistribution. Pipeline code MIT.",
  integrationStatus: "OPERATIONAL",
  notes: "Verified live 2026-11-12: /v1/status + /v1/ohlcv/nse/RELIANCE → HTTP 200 with real rows. Primary EOD source for research-permitted historical data.",
};

const API_BASE = process.env.TEJHQ_API_BASE || "https://api.tejhq.dev";

export interface TejhqStatus {
  trading_date?: string;
  stage?: string;
  prices_published_at?: string;
  derived_published_at?: string;
}

/** Pipeline status — tells us whether today's EOD data has been published. */
export async function tejhqStatus(): Promise<TejhqStatus | null> {
  const res = await politeFetch("TEJHQ", `${API_BASE}/v1/status`, { timeoutMs: 15_000 });
  return res.json ?? null;
}

/** Fetch EOD OHLCV bars for an NSE symbol between dates (inclusive). */
export async function tejhqEodBars(symbol: string, from: string, to: string): Promise<CanonicalBar[]> {
  const url = `${API_BASE}/v1/ohlcv/nse/${encodeURIComponent(symbol)}?from=${from}&to=${to}`;
  const res = await politeFetch("TEJHQ", url, { timeoutMs: 25_000 });
  const rows = res.json?.data ?? (Array.isArray(res.json) ? res.json : []);
  return normaliseTejhqBars(symbol, rows, { endpoint: url });
}

export async function tejhqTest(): Promise<{ ok: boolean; detail: string; latencyMs: number }> {
  const t0 = Date.now();
  try {
    const status = await tejhqStatus();
    if (!status?.trading_date) return { ok: false, detail: "status endpoint reachable but no trading_date in payload", latencyMs: Date.now() - t0 };
    return {
      ok: true,
      detail: `Pipeline status OK — trading_date ${status.trading_date}, stage ${status.stage ?? "?"}, prices published ${status.prices_published_at ?? "?"}`,
      latencyMs: Date.now() - t0,
    };
  } catch (e: any) {
    return { ok: false, detail: String(e?.message ?? e).slice(0, 200), latencyMs: Date.now() - t0 };
  }
}

export function tejhqEnabled(cfg: MdConfig) {
  return resolveEnabled("TEJHQ", cfg).enabled;
}
