/** Labeled price resolution + staleness. Compliance rule: valuation and fills
 *  use LABELED prices only. MOCK bars are the sandbox dataset; TEJHQ bars are
 *  real EOD research data (research-permitted source, clearly labeled
 *  REAL_EOD); KITE/ANGEL/UPSTOX would be authorized broker feeds (not wired).
 *  UNOFFICIAL (Yahoo) prices remain informational-only and are excluded. */
import { db } from "@/lib/db";
import { runEngine } from "@/lib/engine";

const LABELED_PRICE_SOURCES = ["MOCK", "KITE", "ANGEL", "UPSTOX", "TEJHQ"];

export type LabeledPrice = {
  symbol: string;
  price: number;
  ts: Date;
  source: string; // MOCK | TEJHQ | KITE | ANGEL | UPSTOX
  label: "MOCK" | "REAL_EOD" | "LIVE" | "UNOFFICIAL";
  stale: boolean;
  ageMinutes: number | null;
};

export async function getLastLabeledPrice(instrumentId: string): Promise<LabeledPrice | null> {
  // ENTITLEMENT-AWARE (master-prompt §5): candidates are evaluated newest-first
  // and the FIRST bar whose source is permitted for ORDER_PRICING (paper
  // simulation) wins. Unknown/unofficial sources FAIL CLOSED per row — they
  // are skipped, never silently treated as authorized.
  const candidates = await db.priceBar.findMany({
    where: { instrumentId, timeframe: "1d", source: { in: LABELED_PRICE_SOURCES } },
    orderBy: { ts: "desc" },
    take: 10,
  });
  const { sourcePermittedSync } = await import("./market-data/entitlements");
  const bar = candidates.find((b) => sourcePermittedSync(b.source, "ORDER_PRICING"));
  if (!bar) return null;
  const ageMin = (Date.now() - bar.ts.getTime()) / 60000;
  const isMock = bar.source === "MOCK";
  return {
    symbol: "",
    price: bar.close,
    ts: bar.ts,
    source: bar.source,
    label: isMock ? "MOCK" : bar.source === "TEJHQ" ? "REAL_EOD" : "LIVE",
    stale: ageMin > 24 * 60,
    ageMinutes: Math.round(ageMin),
  };
}

/**
 * Entitlement-aware bar retrieval (master-prompt §5). `purpose` is REQUIRED
 * for any caller that lets the rows reach evidence, research output, training
 * or export paths; internal flow-control callers may omit it only when the
 * rows never leave the process as data (slippage volume hints).
 * Unknown sources FAIL CLOSED per row (withheld + audited).
 */
export async function getBars(instrumentId: string, timeframe: string, limit = 500,
                              purpose?: import("./market-data/config").Purpose) {
  const rows = await db.priceBar.findMany({
    where: { instrumentId, timeframe },
    orderBy: { ts: "asc" },
    take: 2000,
  });
  let usable = rows;
  if (purpose) {
    const { filterBarsByPurpose } = await import("./market-data/entitlements");
    usable = filterBarsByPurpose(rows, purpose, `getBars:${instrumentId}`).permitted;
  }
  const mapped = usable.map((r) => ({
    ts: r.ts.toISOString(), o: r.open, h: r.high, l: r.low, c: r.close, v: r.volume,
    source: r.source,
  }));
  return mapped.slice(Math.max(0, mapped.length - limit));
}

/** Resample daily bars to weekly (ISO week buckets). */
export function resampleWeekly(bars: { ts: string; o: number; h: number; l: number; c: number; v: number }[]) {
  const buckets = new Map<string, { ts: string; o: number; h: number; l: number; c: number; v: number }>();
  for (const b of bars) {
    const d = new Date(b.ts);
    const monday = new Date(d);
    monday.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
    monday.setUTCHours(0, 0, 0, 0);
    const key = monday.toISOString().slice(0, 10);
    const cur = buckets.get(key);
    if (!cur) buckets.set(key, { ts: monday.toISOString(), o: b.o, h: b.h, l: b.l, c: b.c, v: b.v });
    else {
      cur.h = Math.max(cur.h, b.h);
      cur.l = Math.min(cur.l, b.l);
      cur.c = b.c;
      cur.v += b.v;
      cur.ts = b.ts;
    }
  }
  return [...buckets.values()];
}

/** Resample 5m bars to 1h. */
export function resampleHourly(bars: { ts: string; o: number; h: number; l: number; c: number; v: number }[]) {
  const buckets = new Map<string, any>();
  for (const b of bars) {
    const d = new Date(b.ts);
    const hour = new Date(d);
    hour.setUTCMinutes(0, 0, 0);
    const key = hour.toISOString();
    const cur = buckets.get(key);
    if (!cur) buckets.set(key, { ts: key, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v });
    else {
      cur.h = Math.max(cur.h, b.h);
      cur.l = Math.min(cur.l, b.l);
      cur.c = b.c;
      cur.v += b.v;
    }
  }
  return [...buckets.values()];
}

/** Simulated intraday tick for the market monitor — deterministic per minute,
 *  clearly labeled MOCK. This is NOT a market feed. */
export function mockTick(symbol: string, basePrice: number, minuteKey: string) {
  let seed = 0;
  const s = symbol + "|" + minuteKey;
  for (let i = 0; i < s.length; i++) seed = (seed * 31 + s.charCodeAt(i)) | 0;
  const rnd = () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const drift = (rnd() - 0.5) * 0.006;
  return { price: Math.round(basePrice * (1 + drift) * 100) / 100, driftPct: Math.round(drift * 10000) / 100 };
}

/** Unofficial Yahoo quote — informational only, never used for orders. */
export async function yahooQuote(yahooSymbol: string) {
  return runEngine<any>("yahoo.quote", { symbol: yahooSymbol }, 20_000);
}

export async function yahooDailyBars(yahooSymbol: string, rangeDays = 365) {
  return runEngine<{ bars: any[] }>("yahoo.bars", { symbol: yahooSymbol, range_days: rangeDays }, 30_000);
}

export async function recordProviderEvent(provider: string, ok: boolean, latencyMs?: number, error?: string) {
  const now = new Date();
  const row = await db.dataProviderStatus.findUnique({ where: { provider } });
  if (!row) return;
  await db.dataProviderStatus.update({
    where: { provider },
    data: {
      status: ok ? "UP" : "DEGRADED",
      lastSuccessAt: ok ? now : row.lastSuccessAt,
      lastErrorAt: ok ? row.lastErrorAt : now,
      lastError: ok ? row.lastError : (error || row.lastError)?.slice(0, 300),
      latencyMs: ok ? latencyMs : row.latencyMs,
    },
  });
}
