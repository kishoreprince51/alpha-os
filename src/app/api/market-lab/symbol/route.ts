/**
 * MARKET LAB DASHBOARD — symbol detail for the stock modal.
 *
 * Returns stored daily + 5-minute bars, the deterministic engine indicator
 * snapshot (reusing the existing market-data MCP tool), stored recommendations
 * and watchlist membership for one instrument. Nothing is fabricated: missing
 * bars/indicators return explicit unavailable flags.
 */
import { ownerGuard } from "@/lib/auth";
import { db } from "@/lib/db";
import { ok, fail, handleError } from "@/lib/api";
import { runEngine } from "@/lib/engine";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function r2(n: number | null | undefined): number | null {
  return n == null || !isFinite(n) ? null : Math.round(n * 100) / 100;
}

export async function GET(req: Request) {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    const url = new URL(req.url);
    const symbol = (url.searchParams.get("symbol") ?? "").toUpperCase().trim();
    if (!symbol) return fail("BAD_REQUEST", "symbol required", 422);
    const inst = await db.instrument.findUnique({ where: { symbol } });
    if (!inst) return fail("NOT_FOUND", `unknown symbol ${symbol}`, 404);

    const [dayRows, intraRows, watchSetting, recs] = await Promise.all([
      db.priceBar.findMany({ where: { instrumentId: inst.id, timeframe: "1d" }, orderBy: { ts: "asc" }, take: 500 }),
      db.priceBar.findMany({ where: { instrumentId: inst.id, timeframe: "5m" }, orderBy: { ts: "asc" }, take: 600 }),
      db.setting.findUnique({ where: { key: "watchlist" } }),
      db.recommendation.findMany({ where: { instrumentId: inst.id }, orderBy: { createdAt: "desc" }, take: 5 }),
    ]);

    const daily = dayRows.map((b) => ({ ts: b.ts.toISOString(), o: b.open, h: b.high, l: b.low, c: b.close, v: b.volume, source: b.source }));
    const intraday = intraRows.map((b) => ({ ts: b.ts.toISOString(), o: b.open, h: b.high, l: b.low, c: b.close, v: b.volume, source: b.source }));
    const closes = daily.map((b) => b.c);
    const last = daily[daily.length - 1] ?? null;
    const prev = daily[daily.length - 2] ?? null;
    const sma50 = closes.length >= 50 ? closes.slice(-50).reduce((s, v) => s + v, 0) / 50 : null;
    const high52 = daily.length ? Math.max(...daily.slice(-252).map((b) => b.h)) : null;
    const low52 = daily.length ? Math.min(...daily.slice(-252).map((b) => b.l)) : null;

    // Deterministic indicator snapshot on the LATEST 400 daily bars (the same
    // engine command the market-data MCP `get_indicators` tool uses).
    let indicators: any = { ok: false, error: { code: "UNAVAILABLE", message: "not fetched" } };
    if (daily.length >= 60) {
      try {
        const recent = daily.slice(-400).map((b) => ({ ts: b.ts, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v }));
        const res = await runEngine<any>("indicators", { bars: recent, timeframe: "1d" }, 30_000);
        const snap = res?.snapshot ?? res;
        indicators = {
          tool: "indicators", ok: true,
          data: { symbol, timeframe: "1d", barsUsed: recent.length, snapshot: snap },
          provenance: { source: last?.source ?? "UNKNOWN", sourceLabel: last?.source ?? "UNKNOWN", freshness: "HISTORICAL", validation: "VALID", exchangeTs: last?.ts ?? null, receivedTs: null },
        };
      } catch (e: any) {
        indicators = { ok: false, error: { code: "ENGINE_UNAVAILABLE", message: String(e?.message ?? e).slice(0, 200) } };
      }
    } else {
      indicators = { ok: false, error: { code: "INSUFFICIENT_DATA", message: `Indicator snapshot needs >= 60 daily bars; ${daily.length} stored.` } };
    }

    const watchlist: string[] = (() => {
      try { return JSON.parse(watchSetting?.value ?? "[]"); } catch { return []; }
    })();

    return ok({
      instrument: {
        symbol: inst.symbol, name: inst.name, exchange: inst.exchange, segment: inst.segment,
        sector: inst.sector, isIndex: inst.isIndex, hasFno: !!inst.hasFno, lotSize: inst.lotSize,
        mcapCr: inst.mcapCr, peRatio: inst.peRatio, week52High: inst.week52High, week52Low: inst.week52Low,
      },
      metrics: {
        ltp: last ? r2(last.c) : null,
        prevClose: prev ? r2(prev.c) : null,
        change: last && prev ? r2(last.c - prev.c) : null,
        changePct: last && prev ? r2((last.c / prev.c - 1) * 100) : null,
        dayHigh: last ? r2(last.h) : null,
        dayLow: last ? r2(last.l) : null,
        volume: last ? last.v : null,
        sma50: r2(sma50),
        above50: sma50 != null && last ? last.c > sma50 : null,
        high52: r2(high52),
        low52: r2(low52),
        lastBarTs: last?.ts ?? null,
        source: last?.source ?? null,
      },
      dailyBars: daily.slice(-260),
      intradayBars: intraday,
      indicators,
      recommendations: recs.map((r) => ({
        id: r.id, recommendation: r.recommendation, status: r.status,
        createdAt: r.createdAt.toISOString(),
        payload: (() => { try { const p = JSON.parse(r.payloadJson); return { strategy: p.strategy, confidence: p.confidence_score, entry: p.entry_zone, stop: p.stop_loss, target: p.target_1, rr: p.risk_reward_ratio }; } catch { return {}; } })(),
      })),
      inWatchlist: watchlist.includes(symbol),
      note: "Stored Alpha OS bars and deterministic engine snapshot. Label follows the stored source (MOCK in the seeded dataset).",
    });
  } catch (e) {
    return handleError(e);
  }
}
