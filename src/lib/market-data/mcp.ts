/**
 * UNIVERSAL MARKET DATA MCP — the single read-only data facade every
 * department consumes (CEO, Market Research, Technical, Fundamental, Quant,
 * Risk, F&O, Committee, Paper Trading).
 *
 * Guarantees:
 *  - every tool result carries PROVENANCE: source, exchange timestamp,
 *    received timestamp, freshness classification and label
 *    (OFFICIAL/AUTHORIZED/UNOFFICIAL/EXPERIMENTAL/DELAYED/HISTORICAL/STALE/MOCK/UNVERIFIED);
 *  - unavailable data is returned as an explicit UNAVAILABLE error — never as
 *    a fabricated success;
 *  - data insufficient for a trading decision carries an explicit
 *    NO_TRADE recommendation;
 *  - read-only: no tool mutates market data; collection stays in the
 *    department pipeline (workflows), consumption happens here.
 */
import { db } from "@/lib/db";
import { runEngine } from "@/lib/engine";
import { selectBestQuote } from "./engine";
import { capabilityById, sourceQualityRank } from "./registry";
import { CANONICAL_TO_YAHOO } from "./normalise";
import { providerEnablement } from "./registry";

export interface McpProvenance {
  source: string;
  sourceLabel: string; // OFFICIAL | AUTHORIZED | UNOFFICIAL | EXPERIMENTAL | DELAYED | HISTORICAL | STALE | MOCK | UNVERIFIED
  exchangeTs: string | null;
  receivedTs: string | null;
  freshness: string;
  validation: string;
  delaySeconds?: number | null;
}

export interface McpResult {
  tool: string;
  ok: boolean;
  data?: unknown;
  error?: { code: string; message: string; no_trade?: boolean };
  provenance?: unknown;
  retrievedAt: string;
}

function provenanceOf(quote: {
  sourceId: string; exchangeTs?: Date | null; receivedTs?: Date | null;
  freshness: string; validationStatus: string; isDelayed?: boolean; delaySeconds?: number | null;
}): McpProvenance {
  const cap = capabilityById(quote.sourceId);
  const label = cap
    ? (cap.permissionCategory === "AUTHORISED_LIVE" ? "AUTHORIZED"
      : cap.permissionCategory === "INFORMATIONAL_ONLY" ? "OFFICIAL_DELAYED_INFO_ONLY"
      : cap.permissionCategory === "RESEARCH_EOD" ? "HISTORICAL_RESEARCH"
      : cap.permissionCategory === "RESTRICTED" ? "RESTRICTED"
      : "UNOFFICIAL")
    : "UNVERIFIED";
  return {
    source: quote.sourceId,
    sourceLabel: quote.freshness === "STALE" ? "STALE" : label,
    exchangeTs: quote.exchangeTs?.toISOString?.() ?? null,
    receivedTs: quote.receivedTs?.toISOString?.() ?? null,
    freshness: quote.freshness,
    validation: quote.validationStatus,
    delaySeconds: quote.delaySeconds ?? null,
  };
}

function unavailable(tool: string, code: string, message: string, noTrade = true): McpResult {
  return { tool, ok: false, error: { code, message, no_trade: noTrade }, provenance: null, retrievedAt: new Date().toISOString() };
}

/* ─────────────────────────── tool implementations ─────────────────────────── */

async function getQuote(args: { symbol: string; exchange?: string }) {
  const exchange = args.exchange ?? "NSE";
  const sel = await selectBestQuote(exchange, args.symbol);
  if (!sel) {
    // no stored quote — try a live collection cycle through the department pipeline
    return unavailable("get_quote", "NO_QUOTE_AVAILABLE",
      `No validated quote stored for ${args.symbol}. Run the Market Data department collection cycle (POST /api/market-data/quotes) or check the provider registry. Data must be validated before trading use.`);
  }
  const q = sel.quote;
  const stale = q.freshness === "STALE";
  return {
    tool: "get_quote",
    ok: true,
    data: {
      symbol: q.symbol, exchange: q.exchange, ltp: q.ltp, open: q.open, high: q.high,
      low: q.low, close: q.close, prevClose: q.prevClose, volume: q.volume,
      changePct: q.changePct, instrumentType: q.instrumentType,
      alternatives: sel.alternatives.map((a: any) => ({ source: a.sourceId, ltp: a.ltp, freshness: a.freshness, receivedAt: a.updatedAt })),
      tradingUsable: !stale && q.freshness !== "CONFLICTED",
      note: stale
        ? "Quote is STALE — data insufficient for trading decisions (NO_TRADE)."
        : q.freshness === "CONFLICTED"
          ? "Sources conflict beyond tolerance — verify manually before any decision (NO_TRADE)."
          : `Freshness ${q.freshness}; quote is ${q.isDelayed ? "delayed" : "as-provided by the source"}.`,
    },
    provenance: provenanceOf(q),
    retrievedAt: new Date().toISOString(),
  };
}

async function getOhlc(args: { symbol: string; timeframe?: string; limit?: number }) {
  const inst = await db.instrument.findUnique({ where: { symbol: args.symbol } });
  if (!inst) return unavailable("get_ohlc", "INSTRUMENT_NOT_FOUND", `${args.symbol} is not in the local universe`);
  const tf = args.timeframe ?? "1d";
  const bars = await db.priceBar.findMany({
    where: { instrumentId: inst.id, timeframe: tf },
    orderBy: { ts: "desc" }, take: Math.min(args.limit ?? 60, 1000),
  });
  if (!bars.length) return unavailable("get_ohlc", "NO_BARS", `No ${tf} bars stored for ${args.symbol}`);
  const sources = [...new Set(bars.map((b) => b.source))];
  const isMock = sources.every((s) => s === "MOCK");
  return {
    tool: "get_ohlc",
    ok: true,
    data: {
      symbol: args.symbol, timeframe: tf, count: bars.length,
      bars: bars.reverse().map((b) => ({ ts: b.ts.toISOString(), o: b.open, h: b.high, l: b.low, c: b.close, v: b.volume, source: b.source })),
      sources,
    },
    provenance: { source: sources.join(","), sourceLabel: isMock ? "MOCK" : "HISTORICAL_RESEARCH", freshness: isMock ? "HISTORICAL" : "HISTORICAL", validation: "VALID", exchangeTs: bars[0].ts.toISOString(), receivedTs: null },
    retrievedAt: new Date().toISOString(),
  };
}

async function getHistoricalData(args: { symbol: string; days?: number; timeframe?: string }) {
  const inst = await db.instrument.findUnique({ where: { symbol: args.symbol } });
  if (!inst) return unavailable("get_historical_data", "INSTRUMENT_NOT_FOUND", `${args.symbol} is not in the local universe`);
  const days = Math.min(args.days ?? 365, 1500);
  const from = new Date(Date.now() - days * 86400_000);
  const bars = await db.priceBar.findMany({
    where: { instrumentId: inst.id, timeframe: args.timeframe ?? "1d", ts: { gte: from } },
    orderBy: { ts: "asc" }, take: 5000,
  });
  if (!bars.length) {
    return unavailable("get_historical_data", "NO_DATASET",
      `No historical dataset for ${args.symbol} covering the requested window. The Historical Data Engineer can sync real EOD bars via POST /api/market-data/history (TejHQ, research-permitted).`);
  }
  const sources = [...new Set(bars.map((b) => b.source))];
  return {
    tool: "get_historical_data",
    ok: true,
    data: {
      symbol: args.symbol, days, count: bars.length, sources,
      coverage: { from: bars[0].ts.toISOString().slice(0, 10), to: bars[bars.length - 1].ts.toISOString().slice(0, 10) },
      bars: bars.map((b) => ({ ts: b.ts.toISOString(), o: b.open, h: b.high, l: b.low, c: b.close, v: b.volume, source: b.source })),
      note: sources.includes("MOCK")
        ? "Dataset includes MOCK (synthetic research) bars — never presented as real market history."
        : "Dataset from research-permitted EOD sources; suitable for backtesting evidence.",
    },
    provenance: { source: sources.join(","), sourceLabel: sources.includes("MOCK") ? "MOCK" : "HISTORICAL_RESEARCH", freshness: "HISTORICAL", validation: "VALID", exchangeTs: bars[bars.length - 1].ts.toISOString(), receivedTs: null },
    retrievedAt: new Date().toISOString(),
  };
}

async function getIndices() {
  const indices = await db.instrument.findMany({ where: { isIndex: true, isActive: true } });
  const out: Array<{ symbol: string; name: string; quote: { ltp: unknown; changePct: unknown; freshness: string; source: string; ts: Date } | null }> = [];
  for (const idx of indices) {
    const sel = await selectBestQuote("NSE", idx.symbol);
    out.push({
      symbol: idx.symbol, name: idx.name,
      quote: sel ? { ltp: sel.quote.ltp, changePct: sel.quote.changePct, freshness: sel.quote.freshness, source: sel.quote.sourceId, ts: sel.quote.updatedAt } : null,
    });
  }
  return {
    tool: "get_indices", ok: true,
    data: { indices: out, note: out.some((o) => !o.quote) ? "Some indices lack validated quotes — run the collection cycle." : "All tracked indices carry validated quotes." },
    provenance: out.filter((o) => o.quote).map((o) => provenanceOf(o.quote as any)),
    retrievedAt: new Date().toISOString(),
  };
}

async function getMarketMovers(args: { direction?: "GAINERS" | "LOSERS" | "BOTH"; limit?: number }) {
  const quotes = await db.marketQuote.findMany({
    where: { validationStatus: "VALID", freshness: { in: ["DELAYED", "LIVE", "INDICATIVE"] } },
    orderBy: { updatedAt: "desc" }, take: 300,
  });
  const bySymbol = new Map<string, any>();
  for (const q of quotes) {
    if (!bySymbol.has(q.symbol)) bySymbol.set(q.symbol, q);
  }
  const rows = [...bySymbol.values()].filter((q) => q.changePct != null);
  if (!rows.length) return unavailable("get_market_movers", "NO_QUOTES", "No validated quotes to rank — run the collection cycle first.");
  const sorted = rows.sort((a, b) => (b.changePct ?? 0) - (a.changePct ?? 0));
  const n = Math.min(args.limit ?? 10, 25);
  return {
    tool: "get_market_movers", ok: true,
    data: {
      gainers: sorted.slice(0, n).map((q) => ({ symbol: q.symbol, changePct: q.changePct, ltp: q.ltp, source: q.sourceId, freshness: q.freshness })),
      losers: sorted.slice(-n).reverse().map((q) => ({ symbol: q.symbol, changePct: q.changePct, ltp: q.ltp, source: q.sourceId, freshness: q.freshness })),
    },
    provenance: sorted.slice(0, n).map((q) => provenanceOf(q)),
    retrievedAt: new Date().toISOString(),
  };
}

async function getMarketNews(args: { symbol?: string; limit?: number }) {
  const where = args.symbol
    ? { instrument: { symbol: args.symbol } }
    : {};
  const news = await db.newsItem.findMany({
    where, orderBy: { publishedAt: "desc" }, take: Math.min(args.limit ?? 15, 50),
  });
  if (!news.length) {
    return unavailable("get_market_news", "NO_NEWS",
      args.symbol ? `No stored news for ${args.symbol}.` : "No news stored. News ingestion runs via the NEWS_WATCH workflow (sources labelled with their origin).");
  }
  const symbols = await db.instrument.findMany({
    where: { id: { in: news.map((n) => n.instrumentId).filter((x): x is string => !!x) } },
    select: { id: true, symbol: true },
  });
  const symById = new Map(symbols.map((s) => [s.id, s.symbol]));
  return {
    tool: "get_market_news", ok: true,
    data: {
      count: news.length,
      items: news.map((n) => ({
        headline: n.headline, summary: n.summary, source: n.source, sourceType: n.sourceType,
        url: n.url, publishedAt: n.publishedAt, sentiment: n.sentiment, symbol: n.instrumentId ? symById.get(n.instrumentId) ?? null : null,
      })),
      note: "News items are informational; sourceType records the ingestion label (MOCK/RSS/etc).",
    },
    provenance: news.slice(0, 5).map((n) => ({ source: n.source, sourceLabel: n.sourceType === "MOCK" ? "MOCK" : "UNOFFICIAL", receivedTs: n.publishedAt?.toISOString?.() ?? null, freshness: "HISTORICAL", validation: "VALID", exchangeTs: n.publishedAt?.toISOString?.() ?? null })),
    retrievedAt: new Date().toISOString(),
  };
}

async function getCompanyProfile(args: { symbol: string }) {
  const inst = await db.instrument.findUnique({ where: { symbol: args.symbol } });
  if (!inst) return unavailable("get_company_profile", "INSTRUMENT_NOT_FOUND", `${args.symbol} is not in the local universe`);
  return {
    tool: "get_company_profile", ok: true,
    data: {
      symbol: inst.symbol, name: inst.name, exchange: inst.exchange, segment: inst.segment,
      sector: inst.sector, lotSize: inst.lotSize, isIndex: inst.isIndex, hasFno: inst.hasFno,
      fundamentals: {
        peRatio: inst.peRatio, pbRatio: inst.roe, roe: inst.roe, debtEquity: inst.debtEquity,
        epsGrowthPct: inst.epsGrowthPct, mcapCr: inst.mcapCr, divYieldPct: inst.divYieldPct,
        week52High: inst.week52High, week52Low: inst.week52Low,
      },
      note: "Fundamentals were seeded for the research sandbox — treat as HISTORICAL estimates and re-verify before relying on them.",
    },
    provenance: { source: "LOCAL_SEED", sourceLabel: "MOCK", freshness: "HISTORICAL", validation: "VALID", exchangeTs: null, receivedTs: null },
    retrievedAt: new Date().toISOString(),
  };
}

async function getFinancialStatements(args: { symbol: string }) {
  const inst = await db.instrument.findUnique({ where: { symbol: args.symbol } });
  if (!inst) return unavailable("get_financial_statements", "INSTRUMENT_NOT_FOUND", `${args.symbol} is not in the local universe`);
  return unavailable("get_financial_statements", "SOURCE_UNAVAILABLE",
    "No compliant free source for full financial statements is currently integrated. Moneycontrol/screener pages are bot-blocked and their terms restrict reuse; NSE/BSE filings require authorised access. Only seeded ratio estimates exist on the instrument profile (get_company_profile). This is an honest data-availability limit, not an error.");
}

async function getCorporateAnnouncements(args: { symbol?: string }) {
  return unavailable("get_corporate_announcements", "SOURCE_RESTRICTED",
    "Official NSE/BSE corporate-announcement feeds require licensed access (NSE Data & Analytics); the public pages block automated access. No compliant free source is integrated. Marked RESTRICTED by policy — the department never scrapes protected surfaces.");
}

async function getEconomicEvents(args: { horizonDays?: number }) {
  const horizon = Math.min(args.horizonDays ?? 14, 60);
  const events = await db.economicEvent.findMany({
    where: { eventDate: { gte: new Date(Date.now() - 86400_000), lte: new Date(Date.now() + horizon * 86400_000) } },
    orderBy: { eventDate: "asc" }, take: 100,
  });
  return {
    tool: "get_economic_events", ok: true,
    data: {
      count: events.length,
      events: events.map((e) => ({
        title: e.title, category: e.category, impact: e.impact, eventDate: e.eventDate,
        affectedSectors: JSON.parse(e.affectedSectorsJson || "[]"), gapRiskNote: e.gapRiskNote,
      })),
      note: "Calendar entries are seeded/planner data (MOCK-labelled in v1) — verify exact timings before trading around them.",
    },
    provenance: { source: "LOCAL_CALENDAR", sourceLabel: "MOCK", freshness: "HISTORICAL", validation: "VALID", exchangeTs: events[0]?.eventDate?.toISOString?.() ?? null, receivedTs: null },
    retrievedAt: new Date().toISOString(),
  };
}

async function getOptionChain(args: { symbol: string }) {
  const inst = await db.instrument.findUnique({ where: { symbol: args.symbol } });
  if (!inst) return unavailable("get_option_chain", "INSTRUMENT_NOT_FOUND", `${args.symbol} is not in the local universe`);
  if (!inst.hasFno) return unavailable("get_option_chain", "NO_FNO", `${args.symbol} has no F&O segment in the local universe`);
  const sel = await selectBestQuote("NSE", args.symbol);
  const spot = sel?.quote?.ltp ?? null;
  if (!spot) return unavailable("get_option_chain", "NO_SPOT", "No validated spot quote — the DERIVED chain would be fabricated from nothing (refused)");
  const chain = await runEngine<any>("mock.chain", { symbol: args.symbol, spot, now: new Date().toISOString() }, 30_000);
  return {
    tool: "get_option_chain", ok: true,
    data: {
      underlying: args.symbol, spot,
      ...chain,
      note: "SIMULATED chain (BS-consistent, MOCK-labelled): no compliant free live option-chain source is integrated yet. Greeks from this chain are DERIVED estimates.",
    },
    provenance: { source: "MOCK_CHAIN", sourceLabel: "MOCK", freshness: "HISTORICAL", validation: "VALID", exchangeTs: new Date().toISOString(), receivedTs: new Date().toISOString() },
    retrievedAt: new Date().toISOString(),
  };
}

async function getMarketDepth(args: { symbol: string }) {
  return unavailable("get_market_depth", "SOURCE_UNAVAILABLE",
    "No compliant free source for real order-book depth is integrated (NSE depth requires licensed access). Refusing to fabricate a book. Simulated fills use spread+impact estimates instead, and say so.");
}

async function getIndicators(args: { symbol: string; timeframe?: string }) {
  const inst = await db.instrument.findUnique({ where: { symbol: args.symbol } });
  if (!inst) return unavailable("get_indicators", "INSTRUMENT_NOT_FOUND", `${args.symbol} is not in the local universe`);
  const tf = args.timeframe ?? "1d";
  const bars = await db.priceBar.findMany({
    where: { instrumentId: inst.id, timeframe: tf }, orderBy: { ts: "asc" }, take: 400,
  });
  if (bars.length < 60) {
    return unavailable("get_indicators", "INSUFFICIENT_DATA",
      `Indicator computation needs ≥60 ${tf} bars; ${bars.length} stored for ${args.symbol}.`);
  }
  const snap = await runEngine<any>("indicators", {
    bars: bars.map((b) => ({ ts: b.ts.toISOString(), o: b.open, h: b.high, l: b.low, c: b.close, v: b.volume })),
    timeframe: tf,
  }, 30_000);
  return {
    tool: "get_indicators", ok: true, data: { symbol: args.symbol, timeframe: tf, barsUsed: bars.length, ...snap },
    provenance: { source: [...new Set(bars.map((b) => b.source))].join(","), sourceLabel: bars.some((b) => b.source === "MOCK") ? "MOCK" : "HISTORICAL_RESEARCH", freshness: "HISTORICAL", validation: "VALID", exchangeTs: bars[bars.length - 1].ts.toISOString(), receivedTs: null },
    retrievedAt: new Date().toISOString(),
  };
}

async function compareDataSources(args: { symbol: string }) {
  const quotes = await db.marketQuote.findMany({
    where: { symbol: args.symbol, validationStatus: "VALID" },
    orderBy: { updatedAt: "desc" }, take: 20,
  });
  if (quotes.length < 2) {
    return unavailable("compare_data_sources", "INSUFFICIENT_SOURCES",
      `Only ${quotes.length} source observation(s) stored for ${args.symbol} — nothing to compare yet. Run collection from two providers.`);
  }
  const bySource = new Map<string, any[]>();
  for (const q of quotes) {
    const arr = bySource.get(q.sourceId) ?? [];
    arr.push(q);
    bySource.set(q.sourceId, arr);
  }
  const rows = [...bySource.entries()].map(([source, qs]) => {
    const cap = capabilityById(source);
    const latest = qs[0];
    return {
      source, name: cap?.name ?? source,
      ltp: latest.ltp, close: latest.close,
      freshness: latest.freshness, isDelayed: latest.isDelayed,
      latencyClass: cap?.latencyClass ?? "NONE",
      permission: cap?.permissionCategory ?? "RESTRICTED",
      qualityRank: sourceQualityRank(cap ?? ({ latencyClass: "NONE" } as any)),
      observations: qs.length,
      updatedAt: latest.updatedAt,
    };
  });
  const ltps = rows.filter((r) => r.ltp != null).map((r) => r.ltp as number);
  const spread = ltps.length >= 2 ? Math.round((Math.max(...ltps) - Math.min(...ltps)) / Math.min(...ltps) * 10000) / 100 : null;
  return {
    tool: "compare_data_sources", ok: true,
    data: {
      symbol: args.symbol, sources: rows,
      maxSpreadPct: spread,
      verdict: spread == null ? "SINGLE_SOURCE" : spread > 1.0 ? "CONFLICTED — do not trade on either value without manual verification" : "SOURCES AGREE within tolerance",
      freshest: rows.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())[0]?.source,
    },
    provenance: rows.map((r) => ({ source: r.source, sourceLabel: r.permission === "UNOFFICIAL_DISPLAY" ? "UNOFFICIAL" : r.permission, freshness: r.freshness, validation: "VALID", exchangeTs: r.updatedAt, receivedTs: r.updatedAt })),
    retrievedAt: new Date().toISOString(),
  };
}

async function getDataFreshness(args: { symbol?: string }) {
  const quotes = await db.marketQuote.findMany({
    where: args.symbol ? { symbol: args.symbol, validationStatus: "VALID" } : { validationStatus: "VALID" },
    orderBy: { updatedAt: "desc" }, take: 100,
  });
  if (!quotes.length) return unavailable("get_data_freshness", "NO_DATA", "No validated quotes stored yet.");
  const now = Date.now();
  return {
    tool: "get_data_freshness", ok: true,
    data: {
      quotes: quotes.map((q) => ({
        symbol: q.symbol, source: q.sourceId, freshness: q.freshness,
        ageSeconds: Math.round((now - q.updatedAt.getTime()) / 1000),
        exchangeTs: q.exchangeTs, receivedTs: q.receivedTs,
        isDelayed: q.isDelayed, delaySeconds: q.delaySeconds,
      })),
      tradingEligible: quotes.filter((q) => !["STALE", "CONFLICTED", "UNAVAILABLE"].includes(q.freshness)).map((q) => `${q.symbol}@${q.sourceId}`),
      noTrade: quotes.filter((q) => ["STALE", "CONFLICTED", "UNAVAILABLE"].includes(q.freshness)).map((q) => `${q.symbol}@${q.sourceId}`),
    },
    provenance: quotes.slice(0, 5).map((q) => provenanceOf(q)),
    retrievedAt: new Date().toISOString(),
  };
}

async function getProviderStatus() {
  const sources = await db.marketDataSource.findMany({ orderBy: { sortOrder: "asc" } });
  const enablement = providerEnablement();
  return {
    tool: "get_provider_status", ok: true,
    data: {
      providers: sources.map((s) => ({
        id: s.id, name: s.name, category: s.category, enabled: s.enabled,
        authRequired: s.authRequired, authStatus: s.authStatus, isFree: s.isFree,
        requiresOwnerApproval: s.requiresOwnerApproval,
        integrationStatus: s.integrationStatus,
        permission: s.permissionCategory,
        latencyClass: s.latencyClass,
        healthScore: s.healthScore,
        licenceNote: s.licenceNote,
        envPolicy: enablement.find((e) => e.id === s.id)?.reason ?? null,
      })),
      note: "environment variable presence is NOT connectivity — use POST /api/market-data/sources {action:'test', id} for a real probe.",
    },
    provenance: sources.map((s) => ({ source: s.id, sourceLabel: s.permissionCategory === "RESTRICTED" ? "RESTRICTED" : s.integrationStatus === "OPERATIONAL" ? "EXPERIMENTAL" : "UNVERIFIED", freshness: "UNAVAILABLE", validation: "VALID", exchangeTs: s.updatedAt?.toISOString?.() ?? null, receivedTs: null })),
    retrievedAt: new Date().toISOString(),
  };
}

/* ─────────────────────────── registry ─────────────────────────── */

export const MCP_TOOLS: Record<string, (args: any) => Promise<McpResult>> = {
  get_quote: (a) => getQuote(a),
  get_ohlc: (a) => getOhlc(a),
  get_historical_data: (a) => getHistoricalData(a),
  get_indices: (a) => getIndices(),
  get_market_movers: (a) => getMarketMovers(a),
  get_market_news: (a) => getMarketNews(a),
  get_company_profile: (a) => getCompanyProfile(a),
  get_financial_statements: (a) => getFinancialStatements(a),
  get_corporate_announcements: (a) => getCorporateAnnouncements(a),
  get_economic_events: (a) => getEconomicEvents(a),
  get_option_chain: (a) => getOptionChain(a),
  get_market_depth: (a) => getMarketDepth(a),
  get_indicators: (a) => getIndicators(a),
  compare_data_sources: (a) => compareDataSources(a),
  get_data_freshness: (a) => getDataFreshness(a),
  get_provider_status: (a) => getProviderStatus(),
};

export function toolCatalogue() {
  const docs: Record<string, string> = {
    get_quote: "Best validated quote for a symbol (freshest source wins; conflicts flagged). Args: {symbol, exchange?}",
    get_ohlc: "Stored OHLCV bars. Args: {symbol, timeframe?, limit?}",
    get_historical_data: "Historical dataset window. Args: {symbol, days?, timeframe?}",
    get_indices: "All tracked index quotes with freshness.",
    get_market_movers: "Top gainers/losers among validated quotes. Args: {direction?, limit?}",
    get_market_news: "Stored news items (labelled). Args: {symbol?, limit?}",
    get_company_profile: "Instrument profile + seeded fundamentals. Args: {symbol}",
    get_financial_statements: "Full statements — currently UNAVAILABLE (no compliant source; honest refusal).",
    get_corporate_announcements: "Announcements — RESTRICTED (licensed access required; never scraped).",
    get_economic_events: "Economic calendar window. Args: {horizonDays?}",
    get_option_chain: "SIMULATED BS-consistent chain (labelled MOCK). Args: {symbol}",
    get_market_depth: "Order-book depth — UNAVAILABLE (no compliant source; never fabricated).",
    get_indicators: "Technical snapshot from stored bars. Args: {symbol, timeframe?}",
    compare_data_sources: "Cross-source price comparison for a symbol. Args: {symbol}",
    get_data_freshness: "Freshness audit + NO_TRADE list. Args: {symbol?}",
    get_provider_status: "Provider registry state (real probe required for connectivity).",
  };
  return Object.keys(MCP_TOOLS).map((name) => ({ name, description: docs[name] ?? "", read_only: true }));
}

const TRADING_TOOL_TOKENS = new Set([
  "place", "submit", "execute", "create", "modify", "cancel", "exit", "close", "buy", "sell",
  "order", "orders", "trade", "trades", "position", "positions", "capital", "budget", "allocate",
  "allocation", "increase", "decrease", "override", "withdraw", "transfer", "lock", "unlock",
  "set", "update", "delete", "patch", "withdraw", "fund", "funds",
]);

/** CAPITAL CONSTITUTION §18: MCP is read-only. Any tool name that looks like a
 * trading, order, capital or budget mutation is refused explicitly. */
export function isTradingToolName(name: string): boolean {
  const tokens = String(name || "").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  return tokens.some((t) => TRADING_TOOL_TOKENS.has(t));
}

export async function invokeMcpTool(name: string, args: Record<string, unknown> = {}): Promise<McpResult> {
  if (isTradingToolName(name)) {
    return {
      tool: name, ok: false,
      error: {
        code: "TRADING_NOT_ALLOWED",
        message: "MCP tools are read-only. Order placement, trade execution, capital allocation and budget changes are not permitted through MCP. Every order must pass the backend Capital Enforcement Engine.",
      },
      retrievedAt: new Date().toISOString(),
    };
  }
  const fn = MCP_TOOLS[name];
  if (!fn) {
    return { tool: name, ok: false, error: { code: "UNKNOWN_TOOL", message: `available: ${Object.keys(MCP_TOOLS).join(", ")}` }, retrievedAt: new Date().toISOString() };
  }
  try {
    return await fn(args);
  } catch (e: any) {
    return { tool: name, ok: false, error: { code: "TOOL_ERROR", message: String(e?.message ?? e).slice(0, 300) }, retrievedAt: new Date().toISOString() };
  }
}
