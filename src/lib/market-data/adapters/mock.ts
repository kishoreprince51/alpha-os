/**
 * MOCK MARKET DATA PROVIDER — TEST FIXTURES ONLY.
 *
 * Generates deterministic, clearly-labelled test data for the automated test
 * suite. Every record carries source "MOCK_TEST" and provenance.testFixture =
 * true, and the ingest pipeline refuses to mix it with provider data
 * (isTest markers + source ids never collide with real providers). This
 * generator exists so tests never depend on — or pollute — real endpoints.
 */
import type { CanonicalBar, CanonicalQuote } from "../types";

export const MOCK_PROVIDER_ID = "MOCK_TEST";

function mulberry32(seed: number) {
  return function () {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Deterministic test quote (LABELLED TEST DATA — not market data). */
export function mockTestQuote(symbol: string, opts: Partial<CanonicalQuote> = {}): CanonicalQuote {
  const rnd = mulberry32(hash(symbol + new Date().toISOString().slice(0, 13)));
  const base = 500 + rnd() * 2000;
  const drift = (rnd() - 0.5) * 0.02;
  const ltp = Math.round(base * (1 + drift) * 100) / 100;
  const open = Math.round(base * 100) / 100;
  return {
    exchange: "NSE",
    symbol,
    instrumentType: "EQUITY",
    dataType: "QUOTE",
    name: `TEST FIXTURE ${symbol}`,
    ltp,
    open,
    high: Math.max(ltp, open) * 1.005,
    low: Math.min(ltp, open) * 0.995,
    close: ltp,
    prevClose: open,
    volume: Math.round(rnd() * 5_000_000),
    changePct: Math.round(((ltp - open) / open) * 10000) / 100,
    exchangeTs: new Date(),
    receivedTs: new Date(),
    source: MOCK_PROVIDER_ID,
    freshness: "INDICATIVE",
    isDelayed: true,
    delaySeconds: 0,
    isStale: false,
    validationStatus: "PENDING",
    provenance: { testFixture: true, note: "TEST DATA — generated for automated tests; never market data" },
    ...opts,
  };
}

/** Deterministic test bars (LABELLED TEST DATA). */
export function mockTestBars(symbol: string, days: number, opts: Partial<CanonicalBar> = {}): CanonicalBar[] {
  const rnd = mulberry32(hash(symbol));
  const out: CanonicalBar[] = [];
  let close = 500 + rnd() * 1000;
  const start = new Date();
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(start.getTime() - i * 24 * 3600_000);
    // skip weekends so series look like trading sessions
    if (d.getUTCDay() === 0 || d.getUTCDay() === 6) continue;
    const open = close;
    const move = (rnd() - 0.48) * 0.03;
    close = Math.round(open * (1 + move) * 100) / 100;
    const high = Math.max(open, close) * (1 + rnd() * 0.008);
    const low = Math.min(open, close) * (1 - rnd() * 0.008);
    out.push({
      exchange: "NSE",
      symbol,
      timeframe: "1d",
      ts: new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 3, 45)), // 09:15 IST
      open, high: Math.round(high * 100) / 100, low: Math.round(low * 100) / 100, close,
      volume: Math.round(rnd() * 8_000_000),
      source: MOCK_PROVIDER_ID,
      validationStatus: "PENDING",
      provenance: { testFixture: true, note: "TEST DATA — generated for automated tests; never market data" },
      ...opts,
    });
  }
  return out;
}

function hash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}
