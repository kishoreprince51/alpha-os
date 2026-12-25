/**
 * Rule-scanner execution service (Module A).
 *
 * Shared by the /api/scan/run route and the background scan scheduler so a
 * scheduled scan and an on-demand scan execute the exact same code path and
 * persist the same artifacts (ScanRun + deduplicated ScanSignal + audit log).
 *
 * Server-only. Reads labeled local bars through the entitlement-aware getBars()
 * and evaluates rules in the deterministic Python engine (scan.rules).
 */
import "server-only";
import { db } from "@/lib/db";
import { getBars } from "@/lib/prices";
import { runEngine } from "@/lib/engine";
import { audit } from "@/lib/audit";

export type UniverseFilters = {
  exchange?: string;
  sector?: string;
  segment?: string;
  symbols?: string[];
  limit?: number;
};

export type ScanDefinitionInput = {
  definitionId?: string | null;
  name?: string;
  ruleset?: unknown;
  universeFilters?: UniverseFilters;
  params?: Record<string, unknown>;
  trigger?: string;
  notify?: boolean;
};

export function istDayKey(d: Date = new Date()): string {
  return new Date(d.getTime() + 5.5 * 3600_000).toISOString().slice(0, 10);
}

const MAX_UNIVERSE = 400;
const SCAN_BARS = 260;
const MIN_BARS = 70;

export function parseJson<T = any>(text: string | null | undefined, fallback: T): T {
  if (!text) return fallback;
  try {
    return JSON.parse(text) as T;
  } catch {
    return fallback;
  }
}

export function parseDefinition(row: any) {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    version: row.version,
    parentId: row.parentId,
    ruleset: parseJson(row.conditionsJson, { logic: "AND", conditions: [] }),
    universeFilters: parseJson(row.universeJson, {}),
    params: parseJson(row.paramsJson, {}),
    scheduleEnabled: row.scheduleEnabled,
    scheduleEveryMin: row.scheduleEveryMin,
    lastRunAt: row.lastRunAt,
    lastStatus: row.lastStatus,
    createdBy: row.createdBy,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

async function loadUniverse(filters: UniverseFilters) {
  const where: Record<string, any> = {
    segment: String(filters.segment || "EQ").toUpperCase(),
    isActive: true,
  };
  if (filters.exchange) where.exchange = String(filters.exchange).toUpperCase();
  if (filters.sector) where.sector = String(filters.sector);
  if (Array.isArray(filters.symbols) && filters.symbols.length > 0) {
    where.symbol = { in: filters.symbols.map((s) => String(s).toUpperCase()).slice(0, MAX_UNIVERSE) };
  }
  const limit = Math.max(1, Math.min(Number(filters.limit ?? MAX_UNIVERSE), MAX_UNIVERSE));
  const instruments = await db.instrument.findMany({
    where,
    select: { id: true, symbol: true, exchange: true, sector: true },
    orderBy: { symbol: "asc" },
    take: limit,
  });

  const nifty = await db.instrument.findUnique({ where: { symbol: "NIFTY50" } });
  const indexBars = nifty ? await getBars(nifty.id, "1d", 300, "RESEARCH") : [];

  const universe: Array<{ symbol: string; bars: any[]; sector?: string; exchange?: string }> = [];
  for (const inst of instruments) {
    const bars = await getBars(inst.id, "1d", SCAN_BARS, "RESEARCH");
    if (bars.length >= 2) {
      universe.push({ symbol: inst.symbol, bars, sector: inst.sector, exchange: inst.exchange });
    }
  }
  return { universe, indexBars, instrumentCount: instruments.length };
}

/**
 * Run a scanner definition or ad-hoc ruleset. Persists the run and suppresses
 * duplicate signals per (scan, symbol, IST day).
 */
export async function runScan(opts: ScanDefinitionInput) {
  const t0 = Date.now();
  let definition: any = null;
  let ruleset: any = opts.ruleset;
  let filters: UniverseFilters = opts.universeFilters || {};
  let params: Record<string, unknown> = { ...(opts.params || {}) };
  let scanName = String(opts.name || "Ad-hoc rule scan");
  let scanId: string | null = opts.definitionId || null;

  if (opts.definitionId) {
    definition = await db.scanDefinition.findUnique({ where: { id: opts.definitionId } });
    if (!definition) {
      throw new Error("SCAN_DEFINITION_NOT_FOUND");
    }
    ruleset = parseJson(definition.conditionsJson, null);
    filters = { ...parseJson(definition.universeJson, {}), ...filters };
    params = { ...parseJson(definition.paramsJson, {}), ...params };
    scanName = definition.name;
    scanId = definition.id;
  }
  if (!ruleset || typeof ruleset !== "object") {
    throw new Error("BAD_RULESET: ruleset with conditions is required");
  }

  const { universe, indexBars, instrumentCount } = await loadUniverse(filters);
  if (universe.length === 0) {
    throw new Error("NO_UNIVERSE: no active EQ instruments matched the universe filter");
  }

  const res = await runEngine<any>("scan.rules", {
    universe,
    index_bars: indexBars,
    ruleset,
    params: { ...params, min_bars: Number(params.min_bars ?? MIN_BARS) },
  }, 180_000);

  const results = Array.isArray(res?.results) ? res.results : [];
  const run = await db.scanRun.create({
    data: {
      universeSize: universe.length,
      paramsJson: JSON.stringify({
        scanId, scanName,
        ruleset: res?.ruleset ?? ruleset,
        universeFilters: filters,
        instrumentCount,
        matched: res?.matched_count ?? results.length,
      }),
      resultsJson: JSON.stringify(res).slice(0, 900_000),
      status: "COMPLETE",
      durationMs: Date.now() - t0,
    },
  });

  // Duplicate-signal suppression: one signal row per (scan, symbol, IST day).
  const dayKey = istDayKey();
  const newSignals: any[] = [];
  let suppressed = 0;
  for (const r of results) {
    const signalKey = `${scanId || `adhoc:${scanName}`}:${r.symbol}:${dayKey}`;
    const existing = await db.scanSignal.findUnique({ where: { signalKey } });
    if (existing) { suppressed += 1; continue; }
    try {
      const created = await db.scanSignal.create({
        data: {
          scanId,
          scanName,
          symbol: r.symbol,
          runId: run.id,
          signalKey,
          score: typeof r.composite === "number" ? r.composite : null,
          evidenceJson: JSON.stringify({ flags: r.flags ?? [], evidence: r.evidence ?? [], metrics: r.metrics ?? {} }).slice(0, 20_000),
        },
      });
      newSignals.push(created);
    } catch {
      suppressed += 1;
    }
  }

  // Alerts: only when asked (on-demand) or for scheduled definitions, and only
  // when there is at least one NEW signal. Telegram is a no-op when unconfigured.
  let telegram: "SENT" | "NOT_SENT" | "NOT_CONFIGURED" = "NOT_SENT";
  if ((opts.notify || definition?.scheduleEnabled) && newSignals.length > 0) {
    try {
      const { sendTelegram } = await import("@/lib/telegram");
      const lines = newSignals.slice(0, 10).map((s) => `• ${s.symbol} (score ${s.score ?? "n/a"})`);
      const text = `Scanner "${scanName}" matched ${newSignals.length} new signal(s):\n${lines.join("\n")}`;
      const out: any = await sendTelegram("ALERT", text);
      telegram = out?.status === "SENT" ? "SENT" : (out?.status === "NOT_CONFIGURED" ? "NOT_CONFIGURED" : "NOT_SENT");
      if (telegram === "SENT") {
        await db.scanSignal.updateMany({ where: { id: { in: newSignals.map((s) => s.id) } }, data: { alerted: true } });
      }
    } catch {
      telegram = "NOT_SENT";
    }
  }

  if (definition) {
    await db.scanDefinition.update({
      where: { id: definition.id },
      data: { lastRunAt: new Date(), lastStatus: `COMPLETE:${results.length} matched` },
    });
  }

  await audit("SYSTEM", "SCAN_RULE_RUN", "ScanRun", run.id,
    `Rule scan "${scanName}": ${universe.length} symbols → ${results.length} matched, ${newSignals.length} new signal(s), ${suppressed} suppressed`,
    { scanId, matched: results.length, newSignals: newSignals.length, suppressed, trigger: opts.trigger ?? "USER" });

  return {
    runId: run.id,
    scanId,
    scanName,
    dayKey,
    universeSize: universe.length,
    matchedCount: res?.matched_count ?? results.length,
    evaluatedCount: res?.evaluated_count ?? 0,
    results,
    skipped: res?.skipped ?? [],
    weights: res?.weights ?? {},
    note: res?.note,
    newSignals: newSignals.length,
    suppressedSignals: suppressed,
    telegram,
    durationMs: run.durationMs,
  };
}
