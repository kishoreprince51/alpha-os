/**
 * Project Alpha — ADDITIVE seed top-up (idempotent, never deletes).
 *
 * Purpose: repair a degraded/partial market dataset (e.g. only a handful of
 * instruments, missing settings/agents/news) WITHOUT wiping or overwriting
 * any existing rows — the opposite of seed.ts --force.
 *
 * What it does:
 *  - generates the standard 43-symbol MOCK dataset via the Python engine
 *  - upserts MISSING instruments; fills ONLY null fields on existing ones
 *  - inserts bars/news/events with skipDuplicates (existing rows untouched)
 *  - adds missing AgentProfiles / DataProviderStatus / StrategyRecords
 *  - creates Settings keys ONLY when the key does not exist yet
 *  - writes one audit-log entry describing the additive top-up
 *
 * Run: bun scripts/seed_topup.ts
 */
import { execFileSync } from "child_process";
import path from "path";
import { PrismaClient } from "@prisma/client";

const db = new PrismaClient();
const ROOT = process.cwd();

function mulberry32(seed: number) {
  return function () {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function crc32(s: string) {
  let c: number = 0xffffffff;
  for (let i = 0; i < s.length; i++) {
    c ^= s.charCodeAt(i);
    for (let k = 0; k < 8; k++) c = (c ^ 0xffffffff) >>> 0;
  }
  return c >>> 0;
}

const AGENTS: Array<[string, string, string]> = [
  ["MASTER_MANAGER", "Master Investment Manager", "Coordinates the committee, resolves disagreements, issues the final recommendation. Cannot override the risk engine."],
  ["MARKET_ANALYST", "Market Analyst", "Index trends, regime context, sector rotation, breadth."],
  ["TECHNICAL_ANALYST", "Technical Analyst", "RSI, MACD, EMA/SMA, Bollinger, Supertrend, ADX, VWAP, S/R levels, candle patterns, multi-timeframe confluence."],
  ["FUNDAMENTAL_ANALYST", "Fundamental Analyst", "P/E, P/B, ROE, D/E, growth, valuation flags on labeled data."],
  ["NEWS_ANALYST", "News & Sentiment Analyst", "Headline sentiment with source reliability and staleness checks."],
  ["QUANT_ANALYST", "Quantitative Research Analyst", "Walk-forward-validated direction models; reports honest NO_EDGE verdicts."],
  ["FNO_SPECIALIST", "F&O Specialist", "PCR, OI change, IV, greeks and liquidity checks on labeled chains."],
  ["BULL_RESEARCHER", "Bull Researcher", "Builds the strongest evidence-grounded bullish case with invalidation conditions."],
  ["BEAR_RESEARCHER", "Bear Researcher", "Attacks the bull case, surfaces contradictions and downside risks."],
  ["RISK_MANAGER", "Risk Manager", "Narrates the deterministic risk engine verdict. Cannot change sizing or limits."],
  ["OPERATIONS_MANAGER", "Operations Manager", "Owns the durable task queue: scheduling, retries, duplicate prevention, lease recovery, worker health."],
  ["SKEPTIC_AUDITOR", "Skeptic / Auditor", "Grounding audit, staleness checks, look-ahead bias and consensus-without-evidence detection."],
  ["RED_TEAM", "Red Team", "Independent adversarial review with authority to recommend NO_TRADE."],
];

const DEFAULT_SETTINGS: Array<[string, string]> = [
  ["llm_provider", "zai"],
  ["llm_max_calls_per_session", "8"],
  ["yahoo_enabled", "true"],
  ["watchlist", JSON.stringify(["RELIANCE", "TCS", "HDFCBANK", "INFY", "TATAMOTORS", "SBIN"])],
];

const PROVIDER_STATUSES = [
  { provider: "MOCK", mode: "SIMULATED", status: "UP", notes: "Deterministic synthetic generator (engine/alpha/mockgen.py). Every value labeled MOCK." },
  { provider: "YAHOO", mode: "UNOFFICIAL", status: "UP", notes: "Unofficial Yahoo Finance quotes — delayed/unlicensed, never used for orders." },
  { provider: "KITE", mode: "LIVE", status: "DISABLED", notes: "Zerodha Kite Connect adapter coded; inert until API key + subscription configured (see Settings)." },
  { provider: "ANGEL", mode: "LIVE", status: "DISABLED", notes: "Angel One SmartAPI adapter coded; inert until credentials configured." },
  { provider: "UPSTOX", mode: "LIVE", status: "DISABLED", notes: "Upstox API adapter coded; inert until credentials configured." },
];

const STRATEGIES = [
  { name: "SMA Crossover (20/50, daily)", kind: "SMA_CROSS", paramsJson: JSON.stringify({ fast: 20, slow: 50 }), status: "PENDING", notes: "Tournament scaffold — awaits walk-forward validation harness (Features roadmap)." },
  { name: "Momentum 20d top-decile", kind: "MOMENTUM", paramsJson: JSON.stringify({ lookback: 20, hold: 10 }), status: "PENDING", notes: "Tournament scaffold." },
  { name: "RS-vs-NIFTY relative strength", kind: "RELATIVE_STRENGTH", paramsJson: JSON.stringify({ window: 20 }), status: "PENDING", notes: "Tournament scaffold." },
];

async function main() {
  const before = {
    instruments: await db.instrument.count(),
    bars: await db.priceBar.count(),
    news: await db.newsItem.count(),
    events: await db.economicEvent.count(),
    agents: await db.agentProfile.count(),
    strategies: await db.strategyRecord.count(),
    settings: await db.setting.count(),
  };
  console.log("[topup] before:", JSON.stringify(before));

  console.log("[topup] generating mock dataset via engine…");
  const started = Date.now();
  const raw = execFileSync(
    process.env.ENGINE_PYTHON || "python3",
    [path.join(ROOT, "engine", "cli.py"), "mock.generate"],
    { input: JSON.stringify({ days: 500 }), maxBuffer: 1 << 28, encoding: "utf8", timeout: 300_000 },
  );
  const out = JSON.parse(raw);
  if (!out.ok) throw new Error(`engine mock.generate failed: ${out.error} ${out.detail || ""}`);
  const g = out.data;
  console.log(`[topup] engine generated in ${((Date.now() - started) / 1000).toFixed(1)}s`);

  const barData = g.daily as Record<string, any[]>;
  const intraday = g.intraday as Record<string, any[]>;
  const universe = g.universe as any[];
  const idBySymbol = new Map<string, string>();

  for (const existing of await db.instrument.findMany()) {
    idBySymbol.set(existing.symbol, existing.id);
  }

  /* 1. instruments — create missing, fill only NULL fields on existing */
  let created = 0, nullsFilled = 0;
  for (const u of universe) {
    const bars = barData[u.symbol] || [];
    const closes = bars.map((b: any) => b.c);
    const highs = bars.map((b: any) => b.h);
    const lows = bars.map((b: any) => b.l);
    const rnd = mulberry32(crc32("fund::" + u.symbol));
    const price = closes[closes.length - 1];
    const fundamentals = {
      peRatio: u.segment === "EQ" ? Math.round((10 + rnd() * 38) * 10) / 10 : null,
      pbRatio: u.segment === "EQ" ? Math.round((0.8 + rnd() * 7) * 10) / 10 : null,
      roe: u.segment === "EQ" ? Math.round((7 + rnd() * 22) * 10) / 10 : null,
      debtEquity: u.segment === "EQ" ? Math.round((0.05 + rnd() * 1.5) * 100) / 100 : null,
      epsGrowthPct: u.segment === "EQ" ? Math.round((-12 + rnd() * 45) * 10) / 10 : null,
      mcapCr: u.segment === "EQ" ? Math.round(price * (20 + rnd() * 900)) : null,
      divYieldPct: u.segment === "EQ" ? Math.round(rnd() * 3.4 * 10) / 10 : null,
      week52High: highs.length ? Math.max(...highs.slice(-250)) : null,
      week52Low: lows.length ? Math.min(...lows.slice(-250)) : null,
    };
    const iid = idBySymbol.get(u.symbol);
    if (!iid) {
      const inst = await db.instrument.create({
        data: {
          symbol: u.symbol, name: u.name, exchange: u.exchange, segment: u.segment,
          sector: u.sector, lotSize: u.lotSize ?? 1, yahooSymbol: u.yahooSymbol,
          isIndex: u.segment === "INDEX", hasFno: !!u.hasFno, ...fundamentals,
        },
      });
      idBySymbol.set(u.symbol, inst.id);
      created++;
    } else {
      const cur = await db.instrument.findUnique({ where: { id: iid } });
      const patch: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(fundamentals)) {
        if ((cur as any)[k] === null && v !== null) (patch as any)[k] = v;
      }
      for (const k of ["name", "exchange", "segment", "sector", "yahooSymbol"] as const) {
        const want = (u as any)[k === "yahooSymbol" ? "yahooSymbol" : k];
        if (want && !(cur as any)[k]) (patch as any)[k] = want;
      }
      if (Object.keys(patch).length) { await db.instrument.update({ where: { id: iid }, data: patch }); nullsFilled++; }
    }
  }
  console.log(`[topup] instruments: ${created} created, ${nullsFilled} existing top-updated (null fields only)`);

  /* 2. bars — manual dedupe protects every existing row
     (Prisma createMany on SQLite does not support skipDuplicates) */
  const existingBarKeys = new Set(
    (await db.priceBar.findMany({ select: { instrumentId: true, timeframe: true, ts: true } }))
      .map((r) => `${r.instrumentId}|${r.timeframe}|${r.ts.toISOString()}`),
  );
  const dailyRows: any[] = [];
  for (const [sym, bars] of Object.entries(barData)) {
    const iid = idBySymbol.get(sym);
    if (!iid) continue;
    for (const b of bars as any[]) {
      const ts = new Date(b.ts);
      const key = `${iid}|1d|${ts.toISOString()}`;
      if (existingBarKeys.has(key)) continue;
      dailyRows.push({
        instrumentId: iid, timeframe: "1d", ts,
        open: b.o, high: b.h, low: b.l, close: b.c, volume: b.v, source: "MOCK",
      });
    }
  }
  for (let i = 0; i < dailyRows.length; i += 2000) {
    await db.priceBar.createMany({ data: dailyRows.slice(i, i + 2000) });
  }
  const intradayRows: any[] = [];
  for (const [sym, bars] of Object.entries(intraday)) {
    const iid = idBySymbol.get(sym);
    if (!iid) continue;
    for (const b of bars as any[]) {
      const ts = new Date(b.ts);
      const key = `${iid}|5m|${ts.toISOString()}`;
      if (existingBarKeys.has(key)) continue;
      intradayRows.push({
        instrumentId: iid, timeframe: "5m", ts,
        open: b.o, high: b.h, low: b.l, close: b.c, volume: b.v, source: "MOCK",
      });
    }
  }
  for (let i = 0; i < intradayRows.length; i += 2000) {
    await db.priceBar.createMany({ data: intradayRows.slice(i, i + 2000) });
  }
  console.log(`[topup] bars inserted (existing rows deduped): ${dailyRows.length} daily new, ${intradayRows.length} intraday new`);

  /* 3. news + events — additive with manual dedupe for idempotent re-runs */
  const existingNewsKeys = new Set(
    (await db.newsItem.findMany({ select: { headline: true, publishedAt: true } }))
      .map((r) => `${r.headline}|${r.publishedAt.toISOString()}`),
  );
  const newsRows = (g.news as any[])
    .map((n) => ({
      instrumentId: idBySymbol.get(n.symbol) ?? null,
      headline: n.headline, summary: n.summary, source: n.source, sourceType: n.sourceType,
      publishedAt: new Date(n.publishedAt), sentiment: n.sentiment, reliability: n.reliability,
      topicsJson: "[]",
    }))
    .filter((n) => !existingNewsKeys.has(`${n.headline}|${n.publishedAt.toISOString()}`));
  if (newsRows.length) await db.newsItem.createMany({ data: newsRows });

  const existingEventKeys = new Set(
    (await db.economicEvent.findMany({ select: { title: true, eventDate: true } }))
      .map((r) => `${r.title}|${r.eventDate.toISOString()}`),
  );
  const eventRows = (g.events as any[])
    .map((e) => ({
      title: e.title, category: e.category, eventDate: new Date(e.eventDate),
      impact: e.impact, affectedSectorsJson: JSON.stringify(e.affectedSectors || []),
      gapRiskNote: e.gapRiskNote, sourceLabel: "MOCK",
    }))
    .filter((e) => !existingEventKeys.has(`${e.title}|${e.eventDate.toISOString()}`));
  if (eventRows.length) await db.economicEvent.createMany({ data: eventRows });

  /* 4. agents / provider statuses / strategies — add missing only */
  for (const [role, name, description] of AGENTS) {
    await db.agentProfile.upsert({ where: { role }, create: { role, name, description, weight: 1 }, update: {} });
  }
  const haveProviders = new Set((await db.dataProviderStatus.findMany()).map((p) => p.provider));
  const missingProviders = PROVIDER_STATUSES.filter((p) => !haveProviders.has(p.provider));
  if (missingProviders.length) await db.dataProviderStatus.createMany({ data: missingProviders });

  const haveStrategies = new Set((await db.strategyRecord.findMany()).map((s) => s.name));
  const missingStrategies = STRATEGIES.filter((s) => !haveStrategies.has(s.name));
  if (missingStrategies.length) await db.strategyRecord.createMany({ data: missingStrategies });

  /* 5. settings — create only when the key does not exist */
  let settingsAdded = 0;
  for (const [key, value] of DEFAULT_SETTINGS) {
    const exists = await db.setting.findUnique({ where: { key } });
    if (!exists) { await db.setting.create({ data: { key, value } }); settingsAdded++; }
  }
  console.log(`[topup] settings added: ${settingsAdded}`);

  /* 6. risk config default — create if missing */
  await db.riskConfig.upsert({ where: { id: "default" }, update: {}, create: { id: "default" } });

  const after = {
    instruments: await db.instrument.count(),
    bars: await db.priceBar.count(),
    news: await db.newsItem.count(),
    events: await db.economicEvent.count(),
    agents: await db.agentProfile.count(),
    strategies: await db.strategyRecord.count(),
    settings: await db.setting.count(),
  };
  await db.auditLog.create({
    data: {
      actor: "SYSTEM", action: "SEED_TOPUP", entity: "DATABASE",
      summary: `Additive MOCK dataset top-up: instruments ${before.instruments}->${after.instruments}, bars ${before.bars}->${after.bars}, news ${before.news}->${after.news}, events ${before.events}->${after.events}, settings ${before.settings}->${after.settings}. No rows deleted or overwritten.`,
      detailsJson: JSON.stringify({ before, after }),
    },
  });
  console.log("[topup] after:", JSON.stringify(after));
  console.log(`[topup] done in ${((Date.now() - started) / 1000).toFixed(1)}s — all existing rows preserved`);
}

main()
  .catch((e) => { console.error("[topup] FAILED:", e); process.exit(1); })
  .finally(() => db.$disconnect());
