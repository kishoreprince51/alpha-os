/**
 * YAHOO FINANCE FALLBACK ADAPTER — unofficial, delayed, display-only.
 *
 * Uses ONLY the public v8 chart endpoint (no crumb/cookie handshake — that
 * pattern is unauthorised and is NOT used). Quotes are labelled UNOFFICIAL /
 * INDICATIVE and can never feed order pricing or be described as exchange
 * feeds. Role in the department: fallback and cross-validation when primary
 * sources fail or disagree.
 */
import type { AdapterCapability, CanonicalBar, CanonicalQuote } from "../types";
import { resolveEnabled, type MdConfig } from "../config";
import { politeFetch } from "../http";
import { normaliseYahooBars, normaliseYahooQuote } from "../normalise";

export const YAHOO_CAPABILITY: AdapterCapability = {
  id: "YAHOO",
  name: "Yahoo Finance (unofficial fallback)",
  category: "FREE_PUBLIC",
  adapterFile: "src/lib/market-data/adapters/yahoo.ts",
  transport: ["REST"],
  exchanges: ["NSE", "BSE"],
  dataTypes: ["QUOTE", "CANDLE"],
  latencyClass: "INDICATIVE",
  historicalDepth: "daily: full history; intraday 5m: recent sessions",
  authRequired: false,
  isFree: true,
  requiresOwnerApproval: false,
  permissionCategory: "UNOFFICIAL_DISPLAY",
  rateLimitNote: "no published allowance — adapter keeps ≥1.5s spacing, single attempts only",
  docsUrl: "https://query1.finance.yahoo.com/v8/finance/chart/",
  licenceNote: "Unofficial/unlicensed endpoint — informational display only; never for orders; no redistribution; never described as an exchange feed",
  integrationStatus: "OPERATIONAL",
  notes: "Verified live 2026-11-12 (RELIANCE.NS chart → 200 with real delayed data). Known caveats: index volume unreliable (same-day bars report 0), MID_SELECT history thin.",
};

const CHART_BASE = process.env.YAHOO_CHART_BASE || "https://query1.finance.yahoo.com/v8/finance/chart";

export async function yahooChart(yahooSymbol: string, range = "5d", interval = "1d"): Promise<{ meta: any; timestamps: number[]; quote: any }> {
  const url = `${CHART_BASE}/${encodeURIComponent(yahooSymbol)}?range=${range}&interval=${interval}`;
  const res = await politeFetch("YAHOO", url, { timeoutMs: 20_000 });
  const result = res.json?.chart?.result?.[0];
  if (!result) throw new Error("YAHOO_EMPTY_CHART");
  return {
    meta: result.meta ?? {},
    timestamps: result.timestamp ?? [],
    quote: result.indicators?.quote?.[0] ?? {},
  };
}

export async function yahooQuote(yahooSymbol: string): Promise<CanonicalQuote> {
  const { meta } = await yahooChart(yahooSymbol, "5d", "1d");
  return normaliseYahooQuote(yahooSymbol, meta, { endpoint: `${CHART_BASE}/${yahooSymbol}` });
}

export async function yahooDailyBars(yahooSymbol: string, range = "1y"): Promise<CanonicalBar[]> {
  const { timestamps, quote } = await yahooChart(yahooSymbol, range, "1d");
  return normaliseYahooBars(yahooSymbol, timestamps, quote, { endpoint: `${CHART_BASE}/${yahooSymbol}`, range });
}

export async function yahooTest(): Promise<{ ok: boolean; detail: string; latencyMs: number }> {
  const t0 = Date.now();
  try {
    const q = await yahooQuote("RELIANCE.NS");
    return {
      ok: q.ltp != null,
      detail: `RELIANCE.NS last ${q.ltp ?? "?"} (unofficial, delayed; exchangeTime ${q.exchangeTs?.toISOString() ?? "n/a"})`,
      latencyMs: Date.now() - t0,
    };
  } catch (e: any) {
    return { ok: false, detail: String(e?.message ?? e).slice(0, 200), latencyMs: Date.now() - t0 };
  }
}

export function yahooEnabled(cfg: MdConfig) {
  return resolveEnabled("YAHOO", cfg).enabled;
}
