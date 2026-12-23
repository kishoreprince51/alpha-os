/**
 * DATA NORMALISATION AGENT — provider shapes → the canonical contract.
 *
 * Symbol standardisation, UTC-internal timestamps, field mapping and
 * provenance preservation for every adopted adapter. Original payloads are
 * digested (SHA-256) into provenance rather than stored whole, keeping the
 * DB small while preserving full traceability.
 */
import type { CanonicalBar, CanonicalQuote } from "./types";
import { parseIstTimestamp } from "./session";
import { createHash } from "node:crypto";

/** Yahoo symbol ↔ canonical NSE symbol map (indices are the special cases). */
export const YAHOO_INDEX_MAP: Record<string, string> = {
  "^NSEI": "NIFTY 50",
  "^NSEBANK": "NIFTY BANK",
  "^BSESN": "SENSEX",
  "^INDIAVIX": "INDIA VIX",
  "NIFTY_FIN_SERVICE.NS": "NIFTY FIN SERVICE",
  "NIFTY_MID_SELECT.NS": "NIFTY MID SELECT",
};

export const CANONICAL_TO_YAHOO: Record<string, string> = Object.fromEntries(
  Object.entries(YAHOO_INDEX_MAP).map(([k, v]) => [v, k]),
);

/** MCP index display names → canonical. */
export const MCP_INDEX_MAP: Record<string, string> = {
  "NIFTY 50": "NIFTY 50",
  "NIFTY BANK": "NIFTY BANK",
  "INDIA VIX": "INDIA VIX",
  "NIFTY FIN SERVICE": "NIFTY FIN SERVICE",
  "NIFTY MID SELECT": "NIFTY MID SELECT",
  "NIFTY NEXT 50": "NIFTY NEXT 50",
};

/** Canonical → internal Instrument.symbol (seeded DB universe). */
export const CANONICAL_TO_INTERNAL: Record<string, string> = {
  "NIFTY 50": "NIFTY50",
  "NIFTY BANK": "BANKNIFTY",
  "INDIA VIX": "INDIAVIX",
};

/** Standardise any provider symbol to the canonical form. */
export function standardiseSymbol(raw: string, provider: string): string {
  const s = raw.trim().toUpperCase();
  if (provider === "YAHOO") {
    return YAHOO_INDEX_MAP[s.toUpperCase()] ?? s.replace(/\.(NS|BO)$/, "");
  }
  return MCP_INDEX_MAP[s] ?? s;
}

export function digest(payload: unknown): string {
  try {
    return createHash("sha256").update(JSON.stringify(payload)).digest("hex").slice(0, 32);
  } catch {
    return "digest-error";
  }
}

/* ─────────────────── TejHQ keyless REST → CanonicalBar ───────────────────
 * GET /v1/ohlcv/nse/RELIANCE?from=&to= →
 * { data: [{ date, open, high, low, close, last, prev_close, volume, turnover, trades }] }
 */
export function normaliseTejhqBars(
  symbol: string,
  rows: Array<Record<string, any>>,
  provenance: Record<string, unknown>,
): CanonicalBar[] {
  const out: CanonicalBar[] = [];
  for (const r of rows ?? []) {
    const ts = parseIstTimestamp(r.date ? `${r.date}T00:00:00+05:30` : null);
    if (!ts) continue;
    out.push({
      exchange: "NSE",
      symbol: standardiseSymbol(symbol, "TEJHQ"),
      timeframe: "1d",
      ts,
      open: Number(r.open),
      high: Number(r.high),
      low: Number(r.low),
      close: Number(r.close ?? r.last),
      volume: Number(r.volume ?? 0),
      source: "TEJHQ",
      validationStatus: "PENDING",
      provenance: { ...provenance, rawDigest: digest(r), rowDate: r.date },
    });
  }
  return out;
}

/* ─────────────────── Yahoo v8 chart → CanonicalQuote / bars ───────────────────
 * meta: { regularMarketPrice, chartPreviousClose, previousClose, regularMarketTime (epoch s),
 *         regularMarketDayHigh/Low, regularMarketVolume, exchangeName }
 */
export function normaliseYahooQuote(
  yahooSymbol: string,
  meta: Record<string, any>,
  provenance: Record<string, unknown>,
): CanonicalQuote {
  const canonical = standardiseSymbol(yahooSymbol, "YAHOO");
  const exchangeTs = meta.regularMarketTime ? new Date(meta.regularMarketTime * 1000) : null;
  const prevClose = meta.chartPreviousClose ?? meta.previousClose ?? null;
  const ltp = meta.regularMarketPrice ?? null;
  const changePct =
    ltp != null && prevClose != null && prevClose > 0
      ? Math.round(((ltp - prevClose) / prevClose) * 10000) / 100
      : null;
  return {
    exchange: yahooSymbol.endsWith(".BO") ? "BSE" : "NSE",
    symbol: canonical,
    instrumentType: canonical.includes("NIFTY") || canonical === "SENSEX" || canonical.includes("VIX") ? "INDEX" : "EQUITY",
    dataType: "QUOTE",
    name: (meta.longName || meta.shortName || canonical) as string,
    ltp,
    high: meta.regularMarketDayHigh ?? null,
    low: meta.regularMarketDayLow ?? null,
    prevClose,
    volume: meta.regularMarketVolume ?? null,
    changePct,
    exchangeTs,
    receivedTs: new Date(),
    source: "YAHOO",
    freshness: "INDICATIVE", // reclassified by freshness engine
    isDelayed: true,
    delaySeconds: null,
    isStale: false,
    validationStatus: "PENDING",
    provenance: { ...provenance, rawDigest: digest(meta), yahooSymbol },
  };
}

export function normaliseYahooBars(
  yahooSymbol: string,
  timestamps: number[],
  quote: { open: number[]; high: number[]; low: number[]; close: number[]; volume: number[] },
  provenance: Record<string, unknown>,
): CanonicalBar[] {
  const out: CanonicalBar[] = [];
  for (let i = 0; i < timestamps.length; i++) {
    const o = quote.open?.[i], h = quote.high?.[i], l = quote.low?.[i], c = quote.close?.[i], v = quote.volume?.[i];
    if ([o, h, l, c].some((x) => x == null)) continue;
    out.push({
      exchange: yahooSymbol.endsWith(".BO") ? "BSE" : "NSE",
      symbol: standardiseSymbol(yahooSymbol, "YAHOO"),
      timeframe: "1d",
      ts: new Date(timestamps[i] * 1000),
      open: o, high: h, low: l, close: c, volume: v ?? 0,
      source: "YAHOO",
      validationStatus: "PENDING",
      provenance: { ...provenance, rawDigest: digest([timestamps[i], o, h, l, c, v]) },
    });
  }
  return out;
}

/* ─────────────────── NSE MCP-CM index quote → CanonicalQuote ───────────────────
 * Parsed JSON text: { nseTimestamp, updatedAt, index: { name?/indexName?, lastPrice, open, dayHigh, dayLow,
 * previousClose, percentChange, ... } }
 */
export function normaliseMcpIndexQuote(
  parsed: Record<string, any>,
  provenance: Record<string, unknown>,
): CanonicalQuote | null {
  const idx = parsed.index ?? parsed;
  const rawName = idx.indexName ?? idx.index ?? idx.name ?? null;
  if (!rawName) return null;
  const canonical = standardiseSymbol(String(rawName), "NSE_MCP");
  const exchangeTs = parseIstTimestamp(parsed.nseTimestamp ?? parsed.lastUpdateTime ?? null);
  const ltp = numOrNull(idx.lastPrice ?? idx.last ?? idx.value ?? idx.closingValue);
  const prevClose = numOrNull(idx.previousClose ?? idx.prevClose);
  return {
    exchange: "NSE",
    symbol: canonical,
    instrumentType: "INDEX",
    dataType: "QUOTE",
    name: String(rawName),
    ltp,
    open: numOrNull(idx.open ?? idx.openingValue),
    high: numOrNull(idx.dayHigh ?? idx.high),
    low: numOrNull(idx.dayLow ?? idx.low),
    prevClose,
    volume: numOrNull(idx.volume ?? idx.totalTradedVolume),
    changePct: numOrNull(idx.percentChange ?? idx.percChange ?? idx.pctChange),
    exchangeTs,
    receivedTs: new Date(),
    source: "NSE_MCP_CM",
    freshness: "DELAYED",
    isDelayed: true,
    delaySeconds: null,
    isStale: false,
    validationStatus: "PENDING",
    provenance: { ...provenance, rawDigest: digest(parsed), providerUpdatedAt: parsed.updatedAt ?? null },
  };
}

/** MCP tools/call content is JSON-in-text — parse defensively. */
export function parseMcpToolText(content: Array<{ type: string; text?: string }> | string | any): any {
  if (typeof content === "string") {
    try { return JSON.parse(content); } catch { return content; }
  }
  if (Array.isArray(content)) {
    const text = content.map((c) => c?.text ?? "").join("");
    try { return JSON.parse(text); } catch { return text; }
  }
  return content;
}

/* ─────────────────── Resampling (3m/15m/30m/60m from 1m/5m base) ─────────────────── */
export function resampleBars(bars: CanonicalBar[], targetMinutes: number, label: string): CanonicalBar[] {
  const out: CanonicalBar[] = [];
  let bucket: CanonicalBar | null = null;
  for (const b of bars) {
    const t = new Date(b.ts);
    t.setUTCSeconds(0, 0);
    const bucketMs = targetMinutes * 60_000;
    const bucketStart = new Date(Math.floor(t.getTime() / bucketMs) * bucketMs);
    if (!bucket || bucket.ts.getTime() !== bucketStart.getTime()) {
      if (bucket) out.push(bucket);
      bucket = { ...b, ts: bucketStart, timeframe: label, derived: true, open: b.open, high: b.high, low: b.low, close: b.close, volume: b.volume };
    } else {
      bucket.high = Math.max(bucket.high, b.high);
      bucket.low = Math.min(bucket.low, b.low);
      bucket.close = b.close;
      bucket.volume += b.volume;
    }
  }
  if (bucket) out.push(bucket);
  return out;
}

function numOrNull(v: any): number | null {
  if (v == null) return null;
  const n = Number(String(v).replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
}
