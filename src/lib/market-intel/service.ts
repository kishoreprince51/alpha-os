/**
 * Market Intelligence service (Module D).
 * Server-only. Loads labeled local bars (entitlement-aware) and calls the
 * deterministic engine (market.intel / market.report). Nothing here fabricates
 * data: missing inputs are reported by the engine as available=false.
 */
import "server-only";
import { db } from "@/lib/db";
import { getBars, getLastLabeledPrice } from "@/lib/prices";
import { runEngine } from "@/lib/engine";

export const REPORT_KINDS = [
  "PRE_MARKET", "INTRADAY", "POST_MARKET", "WEEKLY_REVIEW",
  "SECTOR_ROTATION", "FNO_POSITIONING",
] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];

export function istDayKey(d: Date = new Date()): string {
  return new Date(d.getTime() + 5.5 * 3600_000).toISOString().slice(0, 10);
}

export async function loadMarketIntelPayload() {
  const instruments = await db.instrument.findMany({
    where: { isActive: true },
    select: { id: true, symbol: true, segment: true, sector: true },
    orderBy: { symbol: "asc" },
    take: 500,
  });
  const indexInsts = instruments.filter((i) => i.segment === "INDEX");
  const eqInsts = instruments.filter((i) => i.segment === "EQ").slice(0, 300);

  const indices: Record<string, any[]> = {};
  let vixBars: any[] | null = null;
  for (const inst of indexInsts) {
    const bars = await getBars(inst.id, "1d", 320, "RESEARCH");
    if (inst.symbol === "INDIAVIX") {
      vixBars = bars.length >= 2 ? bars : null;
      continue;
    }
    if (bars.length >= 2) indices[inst.symbol] = bars;
  }

  const universe: Record<string, any[]> = {};
  const sectors: Record<string, string> = {};
  for (const inst of eqInsts) {
    const bars = await getBars(inst.id, "1d", 260, "RESEARCH");
    if (bars.length >= 2) {
      universe[inst.symbol] = bars;
      sectors[inst.symbol] = inst.sector;
    }
  }
  return { indices, universe, sectors, vix_bars: vixBars, lookback: 20 };
}

export async function computeMarketIntel(): Promise<any> {
  const payload = await loadMarketIntelPayload();
  return runEngine<any>("market.intel", payload, 120_000);
}

/** Latest labeled F&O snapshot (SIMULATED mock chain in v1) for the F&O report. */
export async function loadFnoSnapshot(): Promise<any | null> {
  try {
    const inst = await db.instrument.findUnique({ where: { symbol: "NIFTY50" } });
    if (!inst) return null;
    const lp = await getLastLabeledPrice(inst.id);
    if (!lp) return null;
    const chain = await runEngine<any>("mock.chain", { symbol: "NIFTY50", spot: lp.price }, 60_000);
    const [metrics, maxPain, oiBuildup] = await Promise.all([
      runEngine<any>("fno.chain_metrics", { chain: chain.chain, spot: chain.spot }, 30_000),
      runEngine<any>("fno.max_pain", { chain: chain.chain }, 30_000),
      runEngine<any>("fno.oi_buildup", { chain: chain.chain }, 30_000),
    ]);
    return {
      symbol: "NIFTY50", spot: chain.spot, label: "SIMULATED",
      source: chain.source, metrics, maxPain, oiBuildup,
    };
  } catch {
    return null;
  }
}
