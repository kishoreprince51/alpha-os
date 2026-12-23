/**
 * INTRADAY MULTI-TIMEFRAME API — Alpha 3.0 §11: per-timeframe snapshots
 * (1m/3m/5m/15m/30m/60m with honest availability), confluence and the
 * weighted research score, computed by the deterministic engine on the
 * stored labelled bars for one instrument.
 */
import { db } from "@/lib/db";
import { ok, fail, handleError, requireOwner } from "@/lib/api";
import { runEngine } from "@/lib/engine";
import { budgetStatus } from "@/lib/budget";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function GET(req: Request) {
  const denied = await requireOwner();
  if (denied) return denied;
  try {
    const url = new URL(req.url);
    const symbol = (url.searchParams.get("symbol") ?? "RELIANCE").toUpperCase();
    const inst = await db.instrument.findUnique({ where: { symbol } });
    if (!inst) return fail("NOT_FOUND", `unknown symbol ${symbol}`, 404);

    // base intraday bars (stored at 5m resolution, labelled source)
    const bars = await db.priceBar.findMany({
      where: { instrumentId: inst.id, timeframe: "5m" },
      orderBy: { ts: "asc" }, take: 1500,
    });
    if (bars.length < 60) {
      return fail("INSUFFICIENT_DATA", `${symbol} has only ${bars.length} stored 5m bars (need >= 60). No data is fabricated.`, 422);
    }
    const baseBars = bars.map((b) => ({ ts: b.ts.toISOString(), o: b.open, h: b.high, l: b.low, c: b.close, v: b.volume }));

    // index trend context (real latest daily bars, honestly labelled)
    const idx = await db.instrument.findUnique({ where: { symbol: "NIFTY50" } });
    let indexTrend: string | null = null;
    if (idx) {
      const idxBars = await db.priceBar.findMany({
        where: { instrumentId: idx.id, timeframe: "1d" }, orderBy: { ts: "desc" }, take: 220,
      });
      if (idxBars.length >= 60) {
        const closes = idxBars.map((b) => b.close).reverse();
        const ema20 = closes.slice(-20).reduce((s, c) => s + c, 0) / 20;
        const ema50 = closes.slice(-50).reduce((s, c) => s + c, 0) / 50;
        indexTrend = ema20 > ema50 ? "UP" : "DOWN";
      }
    }

    const budget = await budgetStatus();
    const suite = await runEngine<any>("intraday.suite", {
      base_bars: baseBars,
      base_minutes: 5,
      index_trend: indexTrend,
      budget: {
        max_risk_per_position: budget.config.maxRiskPerPosition,
        daily_deployable: budget.config.dailyDeployable,
      },
    }, 60_000);

    return ok({
      symbol: inst.symbol,
      dataLabels: { bars: bars[0].source, note: "stored intraday bars carry their source label (SIMULATED/UNOFFICIAL); no live feed is claimed" },
      suite,
    });
  } catch (e: any) {
    if (/INSUFFICIENT_DATA/.test(String(e?.code ?? ""))) return fail("INSUFFICIENT_DATA", String(e.detail ?? e.message), 422);
    return handleError(e);
  }
}
