/**
 * CENTRAL MARKET DATA ENGINE — the department's processing pipeline.
 *
 *   SOURCE DISCOVERY → DATA COLLECTION → RAW INGESTION → VALIDATION
 *   → NORMALISATION → STORAGE → EVENT DISTRIBUTION → DEPARTMENT CONSUMPTION
 *
 * Guarantees enforced here (not by convention):
 *  - every record carries source, exchange timestamp, received timestamp,
 *    freshness classification and validation status before storage;
 *  - critical validation failures quarantine the record — unverified data
 *    never enters the trusted stream (MarketQuote validationStatus=VALID);
 *  - cross-source conflicts are detected and BOTH observations preserved,
 *    the freshest higher-quality source is surfaced, never silently replaced;
 *  - a fallback does not displace a fresher/better source;
 *  - provider health scores roll forward from feed events;
 *  - every batch leaves an audit trail (MarketDataIngest + bus events + audit log).
 */
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { emit } from "@/lib/office/bus";
import type { CanonicalBar, CanonicalQuote } from "./types";
import { validateQuote, validateBar, detectConflict, findMissingSessions } from "./validation";
import { classifyQuoteFreshness } from "./freshness";
import { loadMdConfig, resolveEnabled } from "./config";
import { capabilityById, sourceQualityRank } from "./registry";
import { nseMcpCmQuote } from "./adapters/nse-mcp";
import { tejhqEodBars, tejhqStatus } from "./adapters/tejhq";
import { yahooQuote } from "./adapters/yahoo";
import { CANONICAL_TO_YAHOO, CANONICAL_TO_INTERNAL } from "./normalise";
import { recordFeedEvent } from "./http";
import { getSessionInfo, istDayKey, istDateKey } from "./session";

const DEFAULT_WATCH = ["NIFTY 50", "NIFTY BANK", "INDIA VIX"];

/* ───────────────────────── quote pipeline ───────────────────────── */

export interface QuoteCollectResult {
  sourceId: string;
  requested: string[];
  ok: string[];
  failed: Array<{ symbol: string; error: string }>;
  quarantined: number;
  conflicts: number;
}

/** Collect quotes for symbols from a provider (with honest per-symbol results). */
export async function collectQuotes(
  sourceId: "NSE_MCP_CM" | "YAHOO",
  symbols: string[],
  opts: { fallback?: boolean } = {},
): Promise<QuoteCollectResult> {
  const cap = capabilityById(sourceId)!;
  const res: QuoteCollectResult = { sourceId, requested: symbols, ok: [], failed: [], quarantined: 0, conflicts: 0 };
  const enabled = resolveEnabled(sourceId, loadMdConfig());
  if (!enabled.enabled) {
    await recordFeedEvent(sourceId, "DISABLED_NOTICE", { detail: enabled.reason });
    return { ...res, failed: symbols.map((s) => ({ symbol: s, error: `provider disabled: ${enabled.reason}` })) };
  }

  for (const symbol of symbols) {
    try {
      let q: CanonicalQuote | null = null;
      if (sourceId === "NSE_MCP_CM") {
        q = await nseMcpCmQuote(symbol);
      } else {
        const ysym = CANONICAL_TO_YAHOO[symbol] ?? `${symbol}.NS`;
        q = await yahooQuote(ysym);
      }
      if (!q || [q.ltp, q.open, q.close].every((v) => v == null)) {
        res.failed.push({ symbol, error: "no usable price in provider response" });
        continue;
      }
      await ingestQuote(q, { fallback: opts.fallback });
      res.ok.push(symbol);
    } catch (e: any) {
      res.failed.push({ symbol, error: String(e?.message ?? e).slice(0, 160) });
    }
  }

  // conflict detection: compare with other sources' latest for same symbol
  for (const symbol of res.ok) {
    await detectAndMarkConflicts(symbol).catch(() => {});
  }
  void cap;
  return res;
}

/** Validate + classify + store ONE canonical quote (the trusted-stream gate). */
export async function ingestQuote(q: CanonicalQuote, opts: { fallback?: boolean } = {}): Promise<"VALID" | "QUARANTINED"> {
  const v = validateQuote(q);
  if (v.status === "QUARANTINED") {
    await db.marketDataQuarantine.create({
      data: {
        sourceId: q.source, exchange: q.exchange, symbol: q.symbol, dataType: "QUOTE",
        reason: v.failedCritical[0] ?? "VALIDATION_FAILED",
        detail: v.rules.filter((r) => !r.passed).map((r) => `${r.rule}: ${r.message}`).join("; ").slice(0, 400),
        dataJson: JSON.stringify({ quote: safeQuote(q), rules: v.rules.filter((r) => !r.passed) }),
      },
    });
    await recordFeedEvent(q.source, "VALIDATION_REJECT", { detail: `${q.symbol}: ${v.failedCritical.join(",")}` });
    return "QUARANTINED";
  }

  // freshness classification (session-aware, provider-contract aware)
  const cap = capabilityById(q.source);
  const fr = await classifyQuoteFreshness(
    { exchange: q.exchange, exchangeTs: q.exchangeTs, receivedTs: q.receivedTs, instrumentType: q.instrumentType },
    cap?.latencyClass ?? "DELAYED",
  );

  // provenance: fallback records are explicitly marked
  const provenance = { ...q.provenance, fallback: !!opts.fallback, warnings: v.failedWarnings };

  await db.marketQuote.upsert({
    where: { exchange_symbol_sourceId: { exchange: q.exchange, symbol: q.symbol, sourceId: q.source } },
    create: {
      exchange: q.exchange, symbol: q.symbol, instrumentType: q.instrumentType, name: q.name ?? null,
      ltp: q.ltp ?? null, open: q.open ?? null, high: q.high ?? null, low: q.low ?? null,
      close: q.close ?? null, prevClose: q.prevClose ?? null, volume: q.volume ?? null, changePct: q.changePct ?? null,
      exchangeTs: q.exchangeTs ?? null, receivedTs: q.receivedTs, sourceId: q.source,
      freshness: fr.freshness, isDelayed: fr.isDelayed, delaySeconds: fr.delaySeconds,
      validationStatus: "VALID", provenanceJson: JSON.stringify(provenance),
    },
    update: {
      ltp: q.ltp ?? null, open: q.open ?? null, high: q.high ?? null, low: q.low ?? null,
      close: q.close ?? null, prevClose: q.prevClose ?? null, volume: q.volume ?? null, changePct: q.changePct ?? null,
      exchangeTs: q.exchangeTs ?? null, receivedTs: q.receivedTs,
      freshness: fr.freshness, isDelayed: fr.isDelayed, delaySeconds: fr.delaySeconds,
      validationStatus: "VALID", provenanceJson: JSON.stringify(provenance),
    },
  });

  emit({
    type: "market-data",
    source: q.source, symbol: q.symbol, freshness: fr.freshness,
    validationStatus: "VALID", ts: new Date().toISOString(),
  });
  return "VALID";
}

/** Cross-source conflict detection for one symbol: compares all VALID
 * observations, marks CONFLICTED beyond tolerance (both kept). */
export async function detectAndMarkConflicts(symbol: string): Promise<{ conflicted: boolean; spreadPct: number | null }> {
  const rows = await db.marketQuote.findMany({
    where: { symbol, validationStatus: "VALID" },
    orderBy: { updatedAt: "desc" },
  });
  if (rows.length < 2) return { conflicted: false, spreadPct: null };
  let conflicted = false;
  let worstSpread: number | null = null;
  for (let i = 0; i < rows.length; i++) {
    for (let j = i + 1; j < rows.length; j++) {
      const a = rows[i], b = rows[j];
      // only compare observations of comparable age (both recent within 15 min)
      if (Math.abs(a.updatedAt.getTime() - b.updatedAt.getTime()) > 15 * 60_000) continue;
      const { conflicted: c, spreadPct } = detectConflict(
        { ltp: a.ltp, close: a.close },
        { ltp: b.ltp, close: b.close },
      );
      if (c) {
        conflicted = true;
        if (worstSpread == null || (spreadPct ?? 0) > worstSpread) worstSpread = spreadPct;
        await db.marketQuote.update({ where: { id: a.id }, data: { freshness: "CONFLICTED" } }).catch(() => {});
        await db.marketQuote.update({ where: { id: b.id }, data: { freshness: "CONFLICTED" } }).catch(() => {});
        await recordFeedEvent(a.sourceId, "SESSION_STATUS", { detail: `conflict on ${symbol}: ${a.sourceId} vs ${b.sourceId} spread ${spreadPct}%` });
      }
    }
  }
  return { conflicted, spreadPct: worstSpread };
}

/** Source selection for consumers: freshest VALID observation wins; quality
 * rank breaks freshness ties; a fallback never displaces a fresher source. */
export async function selectBestQuote(exchange: string, symbol: string): Promise<{ quote: any; alternatives: any[] } | null> {
  const rows = await db.marketQuote.findMany({
    where: { exchange, symbol, validationStatus: "VALID" },
    orderBy: { updatedAt: "desc" },
    take: 10,
  });
  if (!rows.length) return null;
  const scored = rows.map((r) => {
    const cap = capabilityById(r.sourceId);
    const freshnessRank: Record<string, number> = { LIVE: 5, DELAYED: 4, INDICATIVE: 2, HISTORICAL: 3, STALE: 1, UNAVAILABLE: 0, CONFLICTED: 1 };
    return { row: r, score: (freshnessRank[r.freshness] ?? 0) * 10 + sourceQualityRank(cap ?? ({ latencyClass: "NONE" } as any)) };
  });
  scored.sort((a, b) => b.score - a.score);
  return { quote: scored[0].row, alternatives: scored.slice(1).map((s) => s.row) };
}

/* ───────────────────────── EOD bar pipeline (TejHQ → PriceBar) ───────────────────────── */

export interface EodSyncResult {
  sourceId: "TEJHQ";
  symbols: string[];
  stored: number;
  skipped: number;
  quarantined: number;
  missingSessions: Record<string, string[]>;
  errors: Array<{ symbol: string; error: string }>;
}

/**
 * Sync EOD bars from TejHQ into PriceBar (source-labelled). APPEND-ONLY by
 * construction: dates at or before the instrument's last stored bar are
 * skipped, so the labelled MOCK research history is never overwritten or
 * duplicated — real rows only extend the series going forward.
 */
export async function syncEodBars(symbols: string[], days = 30): Promise<EodSyncResult> {
  const res: EodSyncResult = { sourceId: "TEJHQ", symbols, stored: 0, skipped: 0, quarantined: 0, missingSessions: {}, errors: [] };
  const enabled = resolveEnabled("TEJHQ", loadMdConfig());
  if (!enabled.enabled) {
    await recordFeedEvent("TEJHQ", "DISABLED_NOTICE", { detail: enabled.reason });
    res.errors.push({ symbol: "*", error: `provider disabled: ${enabled.reason}` });
    return res;
  }

  const status = await tejhqStatus().catch(() => null);
  const to = status?.trading_date ?? istDayKey();
  const fromDate = new Date(Date.now() - days * 24 * 3600_000);
  const from = fromDate.toISOString().slice(0, 10);

  for (const symbol of symbols) {
    const internal = CANONICAL_TO_INTERNAL[symbol] ?? symbol;
    try {
      const bars = await tejhqEodBars(internal, from, to);
      if (!bars.length) {
        res.errors.push({ symbol, error: `no rows returned for ${from}..${to}` });
        continue;
      }
      // instrument must exist in our universe — the Storage Agent auto-registers
      // instruments discovered from the research-permitted source (TejHQ), so
      // the owner can track any NSE symbol with real EOD data on demand.
      let inst = await db.instrument.findUnique({ where: { symbol: internal } });
      if (!inst) {
        inst = await db.instrument.create({
          data: {
            symbol: internal,
            name: `${internal} (real-data instrument, registered by the Market Data department)`,
            exchange: "NSE",
            segment: "EQ",
            sector: "DATA_ENG_REGISTERED",
            yahooSymbol: `${internal}.NS`,
          },
        }).catch(() => null);
        if (inst) {
          // autonomous universe growth must be traceable: the Storage Agent
          // registers a brand-new instrument outside any seed — audit it.
          await audit("AGENT:DATA_STORAGE_AGENT", "INSTRUMENT_AUTO_REGISTERED", "Instrument", inst.id,
            `Registered ${internal} from TejHQ real-EOD data (no synthetic history — real bars only)`, { symbol: internal });
          res.errors.push({ symbol, error: `registered new instrument ${internal} from TejHQ data (no synthetic history — real bars only)` });
        }
      }
      if (!inst) {
        res.errors.push({ symbol, error: `instrument ${internal} not in local universe (not stored)` });
        continue;
      }
      const last = await db.priceBar.findFirst({
        where: { instrumentId: inst.id, timeframe: "1d" },
        orderBy: { ts: "desc" },
      });
      const lastTs = last?.ts?.getTime() ?? 0;
      let prevClose: number | null = null;
      const storedDates: string[] = [];
      for (const b of bars) {
        const v = validateBar(b, undefined, prevClose);
        const dayKey = istDateKey(b.ts); // IST trading date (bars are stored at IST midnight UTC)
        if (v.status === "QUARANTINED") {
          res.quarantined++;
          await db.marketDataQuarantine.create({
            data: {
              sourceId: "TEJHQ", exchange: "NSE", symbol: internal, dataType: "CANDLE",
              reason: v.failedCritical[0] ?? "VALIDATION_FAILED",
              detail: v.rules.filter((r) => !r.passed).map((r) => `${r.rule}: ${r.message}`).join("; ").slice(0, 300),
              dataJson: JSON.stringify({ bar: { ts: b.ts.toISOString(), o: b.open, h: b.high, l: b.low, c: b.close, v: b.volume } }),
            },
          });
          continue;
        }
        if (b.ts.getTime() <= lastTs) { res.skipped++; continue; } // append-only guard
        const exists = await db.priceBar.findFirst({
          where: { instrumentId: inst.id, timeframe: "1d", ts: b.ts, source: "TEJHQ" },
        });
        if (exists) { res.skipped++; continue; } // duplicate guard
        await db.priceBar.create({
          data: {
            instrumentId: inst.id, timeframe: "1d", ts: b.ts,
            open: b.open, high: b.high, low: b.low, close: b.close, volume: b.volume,
            source: "TEJHQ",
          },
        });
        res.stored++;
        storedDates.push(dayKey);
        prevClose = b.close;
      }
      // missing-session detection (weekend-aware; holidays checked by QA report)
      if (storedDates.length > 2) {
        res.missingSessions[internal] = findMissingSessions(storedDates);
      }
    } catch (e: any) {
      res.errors.push({ symbol, error: String(e?.message ?? e).slice(0, 160) });
    }
  }
  return res;
}

/* ───────────────────────── health + quality ───────────────────────── */

/** Roll provider health score forward from recent feed events (0..1). */
export async function updateProviderHealth(sourceId: string): Promise<number> {
  const since = new Date(Date.now() - 24 * 3600_000);
  const events = await db.marketDataFeedEvent.findMany({
    where: { sourceId, createdAt: { gte: since } },
    orderBy: { createdAt: "desc" }, take: 200,
  });
  if (!events.length) return 0.5; // no evidence → neutral, never invented
  const ok = events.filter((e) => e.kind === "REQUEST_OK").length;
  const penalise = events.filter((e) => ["REQUEST_ERROR", "TIMEOUT", "RATE_LIMITED", "VALIDATION_REJECT"].includes(e.kind)).length;
  const score = Math.max(0, Math.min(1, ok / Math.max(1, ok + penalise)));
  await db.marketDataSource.update({
    where: { id: sourceId },
    data: { healthScore: Math.round(score * 100) / 100 },
  }).catch(() => {});
  return score;
}

/** Data-quality report over the last N hours (the Validation Agent's report). */
export async function runQualityReport(windowHours = 24): Promise<any> {
  const since = new Date(Date.now() - windowHours * 3600_000);
  const [quotes, quarantine, conflicts, ingests, feedEvents] = await Promise.all([
    db.marketQuote.count({ where: { updatedAt: { gte: since } } }),
    db.marketDataQuarantine.findMany({ where: { createdAt: { gte: since } } }),
    db.marketQuote.count({ where: { freshness: "CONFLICTED", updatedAt: { gte: since } } }),
    db.marketDataIngest.findMany({ where: { startedAt: { gte: since } }, orderBy: { startedAt: "desc" } }),
    db.marketDataFeedEvent.count({ where: { createdAt: { gte: since } } }),
  ]);
  const staleRecords = await db.marketQuote.count({ where: { freshness: "STALE", updatedAt: { gte: since } } });
  const ruleCounts: Record<string, number> = {};
  for (const q of quarantine) ruleCounts[q.reason] = (ruleCounts[q.reason] ?? 0) + 1;
  const session = await getSessionInfo("NSE");
  const checked = quotes + quarantine.length;
  const passed = quotes;
  const report = await db.marketDataQualityReport.create({
    data: {
      windowHours,
      checked, passed,
      quarantined: quarantine.length,
      conflicts, staleRecords,
      missingUpdates: 0,
      successRate: checked ? Math.round((passed / checked) * 10000) / 100 : 0,
      failuresJson: JSON.stringify(ruleCounts),
      notes: `Session ${session.phase}${session.note ? ` (${session.note})` : ""}; ${ingests.length} ingest batches, ${feedEvents} feed events in window.`,
    },
  });
  return report;
}

/** Record an ingest batch (provenance ledger). */
export async function recordIngest(entry: {
  sourceId: string; kind: string; exchange?: string | null; symbols?: string[];
  recordsIn?: number; recordsStored?: number; quarantined?: number;
  status?: string; detail?: unknown; workflowId?: string | null;
}) {
  const row = await db.marketDataIngest.create({
    data: {
      sourceId: entry.sourceId, kind: entry.kind, exchange: entry.exchange ?? null,
      symbolsJson: JSON.stringify(entry.symbols ?? []),
      recordsIn: entry.recordsIn ?? 0, recordsStored: entry.recordsStored ?? 0,
      quarantined: entry.quarantined ?? 0, status: entry.status ?? "COMPLETE",
      detailJson: JSON.stringify(entry.detail ?? {}).slice(0, 8000),
      workflowId: entry.workflowId ?? null,
      finishedAt: new Date(),
    },
  });
  return row;
}

/** Department health snapshot (used by overview + CEO context). */
export async function departmentHealth() {
  const sources = await db.marketDataSource.findMany({ orderBy: { sortOrder: "asc" } });
  const cfg = loadMdConfig();
  const [latestQuotes, lastIngest, lastReport, quarantine24h] = await Promise.all([
    db.marketQuote.findMany({ where: { validationStatus: "VALID" }, orderBy: { updatedAt: "desc" }, take: 200 }),
    db.marketDataIngest.findFirst({ orderBy: { startedAt: "desc" } }),
    db.marketDataQualityReport.findFirst({ orderBy: { runTs: "desc" } }),
    db.marketDataQuarantine.count({ where: { createdAt: { gte: new Date(Date.now() - 24 * 3600_000) } } }),
  ]);
  const enabledIds = new Set(
    sources.filter((s) => resolveEnabled(s.id, cfg).enabled).map((s) => s.id),
  );
  const operational = sources.filter((s) => enabledIds.has(s.id) && ["OPERATIONAL", "VERIFIED_RESTRICTED"].includes(s.integrationStatus));
  const freshest = latestQuotes[0] ?? null;
  const errors24h = await db.marketDataFeedEvent.count({
    where: { createdAt: { gte: new Date(Date.now() - 24 * 3600_000) }, kind: { in: ["REQUEST_ERROR", "TIMEOUT", "RATE_LIMITED"] } },
  });
  return {
    providersTotal: sources.length,
    providersEnabled: enabledIds.size,
    providersOperational: operational.map((s) => s.id),
    freshestQuote: freshest ? { symbol: freshest.symbol, source: freshest.sourceId, ts: freshest.updatedAt.toISOString(), freshness: freshest.freshness } : null,
    lastIngestAt: lastIngest?.startedAt?.toISOString() ?? null,
    lastQualityReport: lastReport
      ? { runTs: lastReport.runTs.toISOString(), successRate: lastReport.successRate, quarantined: lastReport.quarantined }
      : null,
    quarantine24h,
    errors24h,
    mode: cfg.mode,
  };
}

function safeQuote(q: CanonicalQuote) {
  return {
    exchange: q.exchange, symbol: q.symbol, ltp: q.ltp, open: q.open, high: q.high, low: q.low,
    close: q.close, volume: q.volume, exchangeTs: q.exchangeTs?.toISOString() ?? null,
    source: q.source, provenance: q.provenance,
  };
}

export { DEFAULT_WATCH };
export async function logDeptAudit(action: string, summary: string, details: Record<string, unknown> = {}) {
  await audit("SYSTEM", action, "MarketDataDepartment", "DATA_ENG", summary, details).catch(() => {});
}
