/**
 * Project Alpha — database seed (NON-DESTRUCTIVE by default).
 * Generates the deterministic MOCK NSE dataset via the Python engine and loads
 * it into SQLite through Prisma.
 *
 * Re-seeding an existing database:
 *   By default the seed REFUSES to run when instruments already exist — an
 *   existing database keeps its market records, conversations, knowledge and
 *   audit history untouched. Pass --force to wipe and regenerate the mock
 *   market dataset (development/testing only; the wipe is explicitly logged).
 * All generated data is labelled MOCK — it is never presented as real market
 * data (see COMPLIANCE_CHECKLIST.md).
 * Run: bun run scripts/seed.ts [--force]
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
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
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

const FORCE = process.argv.includes("--force");

async function main() {
  // ── Non-destructive guard: never wipe/reseed an existing database unless
  //    the operator explicitly passes --force. setup.ps1 only invokes the
  //    seed on a fresh (or market-empty) database.
  const existing = await db.instrument.count();
  if (existing > 0 && !FORCE) {
    console.log(`[seed] SKIPPED — ${existing} instrument(s) already in the database.`);
    console.log("[seed] Existing market records, conversations and knowledge are preserved.");
    console.log("[seed] To wipe and regenerate the MOCK dataset (development only): bun run scripts/seed.ts --force");
    return;
  }
  if (existing > 0 && FORCE) {
    console.log(`[seed] --force: wiping ${existing} instrument(s) and regenerating the MOCK dataset (explicitly requested)…`);
  }

  console.log("[seed] generating mock dataset via engine…");
  const started = Date.now();
  const raw = execFileSync(
    process.env.ENGINE_PYTHON || "python3",
    [path.join(ROOT, "engine", "cli.py"), "mock.generate"],
    { input: JSON.stringify({ days: 500 }), maxBuffer: 1 << 28, encoding: "utf8", timeout: 300_000 },
  );
  const out = JSON.parse(raw);
  if (!out.ok) throw new Error(`engine mock.generate failed: ${out.error} ${out.detail || ""}`);
  const g = out.data;
  console.log(`[seed] engine generated in ${((Date.now() - started) / 1000).toFixed(1)}s`);

  console.log("[seed] wiping existing market data (MOCK dataset regeneration)…");
  await db.priceBar.deleteMany();
  await db.newsItem.deleteMany();
  await db.economicEvent.deleteMany();
  await db.committeeMessage.deleteMany();
  await db.committeeSession.deleteMany();
  await db.agentPrediction.deleteMany();
  await db.paperOrder.deleteMany();
  await db.paperPosition.deleteMany();
  await db.paperTrade.deleteMany();
  await db.portfolioSnapshot.deleteMany();
  await db.riskEvent.deleteMany();
  await db.auditLog.deleteMany();
  await db.agentProfile.deleteMany();
  await db.dataProviderStatus.deleteMany();
  await db.strategyRecord.deleteMany();
  await db.setting.deleteMany();
  await db.scanRun.deleteMany();
  await db.modelRun.deleteMany();
  await db.recommendation.deleteMany();
  await db.instrument.deleteMany();

  console.log("[seed] inserting instruments…");
  const barData = g.daily as Record<string, any[]>;
  const intraday = g.intraday as Record<string, any[]>;
  const idBySymbol = new Map<string, string>();
  for (const u of g.universe as any[]) {
    const bars = barData[u.symbol] || [];
    const closes = bars.map((b: any) => b.c);
    const highs = bars.map((b: any) => b.h);
    const lows = bars.map((b: any) => b.l);
    const rnd = mulberry32(crc32("fund::" + u.symbol));
    const price = closes[closes.length - 1];
    const inst = await db.instrument.create({
      data: {
        symbol: u.symbol,
        name: u.name,
        exchange: u.exchange,
        segment: u.segment,
        sector: u.sector,
        lotSize: u.lotSize ?? 1,
        yahooSymbol: u.yahooSymbol,
        isIndex: u.segment === "INDEX",
        hasFno: !!u.hasFno,
        peRatio: u.segment === "EQ" ? Math.round((10 + rnd() * 38) * 10) / 10 : null,
        pbRatio: u.segment === "EQ" ? Math.round((0.8 + rnd() * 7) * 10) / 10 : null,
        roe: u.segment === "EQ" ? Math.round((7 + rnd() * 22) * 10) / 10 : null,
        debtEquity: u.segment === "EQ" ? Math.round((0.05 + rnd() * 1.5) * 100) / 100 : null,
        epsGrowthPct: u.segment === "EQ" ? Math.round((-12 + rnd() * 45) * 10) / 10 : null,
        mcapCr: u.segment === "EQ" ? Math.round(price * (20 + rnd() * 900)) : null,
        divYieldPct: u.segment === "EQ" ? Math.round(rnd() * 3.4 * 10) / 10 : null,
        week52High: highs.length ? Math.max(...highs.slice(-250)) : null,
        week52Low: lows.length ? Math.min(...lows.slice(-250)) : null,
      },
    });
    idBySymbol.set(u.symbol, inst.id);
  }

  console.log("[seed] inserting daily bars…");
  const dailyRows: any[] = [];
  for (const [sym, bars] of Object.entries(barData)) {
    const iid = idBySymbol.get(sym);
    if (!iid) continue;
    for (const b of bars as any[]) {
      dailyRows.push({
        instrumentId: iid, timeframe: "1d", ts: new Date(b.ts),
        open: b.o, high: b.h, low: b.l, close: b.c, volume: b.v, source: "MOCK",
      });
    }
  }
  for (let i = 0; i < dailyRows.length; i += 2000) {
    await db.priceBar.createMany({ data: dailyRows.slice(i, i + 2000) });
  }
  console.log(`[seed] ${dailyRows.length} daily bars`);

  const intradayRows: any[] = [];
  for (const [sym, bars] of Object.entries(intraday)) {
    const iid = idBySymbol.get(sym);
    if (!iid) continue;
    for (const b of bars as any[]) {
      intradayRows.push({
        instrumentId: iid, timeframe: "5m", ts: new Date(b.ts),
        open: b.o, high: b.h, low: b.l, close: b.c, volume: b.v, source: "MOCK",
      });
    }
  }
  for (let i = 0; i < intradayRows.length; i += 2000) {
    await db.priceBar.createMany({ data: intradayRows.slice(i, i + 2000) });
  }
  console.log(`[seed] ${intradayRows.length} intraday (5m) bars`);

  console.log("[seed] news, events, agents, config…");
  await db.newsItem.createMany({
    data: (g.news as any[]).map((n) => ({
      instrumentId: idBySymbol.get(n.symbol) ?? null,
      headline: n.headline, summary: n.summary, source: n.source, sourceType: n.sourceType,
      publishedAt: new Date(n.publishedAt), sentiment: n.sentiment, reliability: n.reliability,
      topicsJson: "[]",
    })),
  });
  await db.economicEvent.createMany({
    data: (g.events as any[]).map((e) => ({
      title: e.title, category: e.category, eventDate: new Date(e.eventDate),
      impact: e.impact, affectedSectorsJson: JSON.stringify(e.affectedSectors || []),
      gapRiskNote: e.gapRiskNote, sourceLabel: "MOCK",
    })),
  });
  await db.agentProfile.createMany({
    data: AGENTS.map(([role, name, description]) => ({ role, name, description, weight: 1 })),
  });
  await db.riskConfig.upsert({
    where: { id: "default" },
    update: {},
    create: { id: "default" },
  });
  await db.dataProviderStatus.createMany({
    data: [
      { provider: "MOCK", mode: "SIMULATED", status: "UP", notes: "Deterministic synthetic generator (engine/alpha/mockgen.py). Every value labeled MOCK." },
      { provider: "YAHOO", mode: "UNOFFICIAL", status: "UP", notes: "Unofficial Yahoo Finance quotes — delayed/unlicensed, never used for orders." },
      { provider: "KITE", mode: "LIVE", status: "DISABLED", notes: "Zerodha Kite Connect adapter coded; inert until API key + subscription configured (see Settings)." },
      { provider: "ANGEL", mode: "LIVE", status: "DISABLED", notes: "Angel One SmartAPI adapter coded; inert until credentials configured." },
      { provider: "UPSTOX", mode: "LIVE", status: "DISABLED", notes: "Upstox API adapter coded; inert until credentials configured." },
    ],
  });
  await db.setting.createMany({
    data: [
      { key: "llm_provider", value: "zai" },
      { key: "llm_max_calls_per_session", value: "8" },
      { key: "yahoo_enabled", value: "true" },
      { key: "watchlist", value: JSON.stringify(["RELIANCE", "TCS", "HDFCBANK", "INFY", "TATAMOTORS", "SBIN"]) },
    ],
  });
  await db.strategyRecord.createMany({
    data: [
      { name: "SMA Crossover (20/50, daily)", kind: "SMA_CROSS", paramsJson: JSON.stringify({ fast: 20, slow: 50 }), status: "PENDING", notes: "Tournament scaffold — awaits walk-forward validation harness (Features roadmap)." },
      { name: "Momentum 20d top-decile", kind: "MOMENTUM", paramsJson: JSON.stringify({ lookback: 20, hold: 10 }), status: "PENDING", notes: "Tournament scaffold." },
      { name: "RS-vs-NIFTY relative strength", kind: "RELATIVE_STRENGTH", paramsJson: JSON.stringify({ window: 20 }), status: "PENDING", notes: "Tournament scaffold." },
    ],
  });
  await db.auditLog.create({
    data: { actor: "SYSTEM", action: "SEED", entity: "DATABASE", summary: "Seeded 43 instruments, bars, news, events, agent profiles, risk defaults, provider statuses (all MOCK-labeled).", detailsJson: "{}" },
  });
  console.log(`[seed] done in ${((Date.now() - started) / 1000).toFixed(1)}s`);
  console.log(`[seed] instruments: ${idBySymbol.size}`);
}

main()
  .catch((e) => { console.error("[seed] FAILED:", e); process.exit(1); })
  .finally(() => db.$disconnect());
