/**
 * MARKET LAB DASHBOARD — overview data for Alpha OS.
 *
 * Reads the real Alpha OS market data store (Instrument master + PriceBar)
 * and returns one consistent payload for the Market Lab UI:
 *   indices, watchlist, breadth, sectors, per-stock metrics, sparklines.
 *
 * Every number comes from stored bars and carries the source label (MOCK /
 * provider). No live feed is claimed and nothing is fabricated: instruments
 * without bars are returned with available=false.
 */
import { ownerGuard } from "@/lib/auth";
import { db } from "@/lib/db";
import { ok, handleError } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type BarRow = { instrumentId: string; ts: Date; open: number; high: number; low: number; close: number; volume: number; source: string };

function pct(a: number, b: number | null | undefined): number | null {
  if (a == null || b == null || !isFinite(a) || !isFinite(b) || b === 0) return null;
  return (a / b - 1) * 100;
}
function r2(n: number | null | undefined): number | null {
  return n == null || !isFinite(n) ? null : Math.round(n * 100) / 100;
}
function retFrom(closes: number[], lookback: number): number | null {
  if (closes.length <= lookback) return null;
  return pct(closes[closes.length - 1], closes[closes.length - 1 - lookback]);
}
function istSession() {
  const now = new Date();
  const istMs = now.getTime() + 5.5 * 3600 * 1000;
  const d = new Date(istMs);
  const day = d.getUTCDay();
  const mins = d.getUTCHours() * 60 + d.getUTCMinutes();
  const weekend = day === 0 || day === 6;
  const status = weekend ? "CLOSED" : mins < 555 ? "PRE_OPEN" : mins <= 930 ? "OPEN" : "CLOSED";
  return {
    status,
    weekend,
    istTime: d.toISOString().slice(11, 19),
    istDate: d.toISOString().slice(0, 10),
    label: weekend ? "MARKET CLOSED (WEEKEND)" : status === "OPEN" ? "SESSION OPEN" : status === "PRE_OPEN" ? "PRE-OPEN" : "MARKET CLOSED",
    note: "Clock-based NSE session indicator (09:15–15:30 IST weekdays). Displayed prices are the last stored bars, not a live tick feed.",
  };
}

export async function GET() {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    const [instruments, watchSetting, dayBars, intradayGroups] = await Promise.all([
      db.instrument.findMany({ where: { isActive: true }, orderBy: { symbol: "asc" } }),
      db.setting.findUnique({ where: { key: "watchlist" } }),
      db.priceBar.findMany({
        where: { timeframe: "1d" },
        orderBy: { ts: "asc" },
        select: { instrumentId: true, ts: true, open: true, high: true, low: true, close: true, volume: true, source: true },
      }),
      db.priceBar.groupBy({ by: ["instrumentId"], where: { timeframe: "5m" }, _count: { _all: true } }),
    ]);

    const watchlist: string[] = (() => {
      try { return JSON.parse(watchSetting?.value ?? "[]"); } catch { return []; }
    })();
    const intradaySet = new Set(intradayGroups.map((g) => g.instrumentId));

    const byInst = new Map<string, BarRow[]>();
    for (const b of dayBars as BarRow[]) {
      const arr = byInst.get(b.instrumentId);
      if (arr) arr.push(b); else byInst.set(b.instrumentId, [b]);
    }

    const sources = new Set<string>();
    let latestBarTs: string | null = null;
    for (const bars of byInst.values()) {
      const last = bars[bars.length - 1];
      if (last?.source) sources.add(last.source);
      if (last && (!latestBarTs || last.ts.toISOString() > latestBarTs)) latestBarTs = last.ts.toISOString();
    }

    const stocks: any[] = [];
    const indices: any[] = [];

    for (const inst of instruments) {
      const bars = byInst.get(inst.id) ?? [];
      const base = {
        symbol: inst.symbol,
        name: inst.name,
        exchange: inst.exchange,
        segment: inst.segment,
        sector: inst.sector ?? "OTHER",
        isIndex: inst.isIndex,
        hasFno: !!inst.hasFno,
        lotSize: inst.lotSize ?? null,
        mcapCr: inst.mcapCr ?? null,
        peRatio: inst.peRatio ?? null,
        hasIntraday: intradaySet.has(inst.id),
        lastBarTs: bars.length ? bars[bars.length - 1].ts.toISOString() : null,
        source: bars.length ? bars[bars.length - 1].source : null,
      };
      if (!bars.length) {
        const row = { ...base, available: false, ltp: null, prevClose: null, change: null, changePct: null,
          w1: null, m1: null, m3: null, dayHigh: null, dayLow: null, volume: null, volRatio: null,
          sma50: null, above50: null, near52w: null, high52: null, low52: null, sparkline: [] as number[] };
        (inst.isIndex ? indices : stocks).push(row);
        continue;
      }
      const closes = bars.map((b) => b.close);
      const last = bars[bars.length - 1];
      const prev = bars.length > 1 ? bars[bars.length - 2].close : null;
      const change = prev != null ? last.close - prev : null;
      const changePct = r2(pct(last.close, prev));
      const lastVol = last.volume ?? 0;
      const prevVols = bars.slice(-21, -1).map((b) => b.volume ?? 0).filter((v) => v > 0);
      const avgVol = prevVols.length ? prevVols.reduce((s, v) => s + v, 0) / prevVols.length : null;
      const sma50 = closes.length >= 50 ? closes.slice(-50).reduce((s, v) => s + v, 0) / 50 : null;
      const high52 = bars.length ? Math.max(...bars.slice(-252).map((b) => b.high)) : null;
      const low52 = bars.length ? Math.min(...bars.slice(-252).map((b) => b.low)) : null;

      const row = {
        ...base,
        available: true,
        ltp: r2(last.close),
        prevClose: r2(prev),
        change: r2(change),
        changePct,
        w1: r2(retFrom(closes, 5)),
        m1: r2(retFrom(closes, 21)),
        m3: r2(retFrom(closes, 63)),
        dayHigh: r2(last.high),
        dayLow: r2(last.low),
        volume: lastVol,
        volRatio: r2(avgVol && avgVol > 0 ? lastVol / avgVol : null),
        sma50: r2(sma50),
        above50: sma50 != null ? last.close > sma50 : null,
        near52w: high52 ? last.close >= high52 * 0.95 : null,
        high52: r2(high52),
        low52: r2(low52),
        sparkline: closes.slice(-40).map((c) => Math.round(c * 100) / 100),
      };
      (inst.isIndex ? indices : stocks).push(row);
    }

    // Sector aggregation (equal-weight across available EQ stocks in each sector).
    const sectorMap = new Map<string, any[]>();
    for (const s of stocks) {
      if (!s.available || s.segment !== "EQ") continue;
      const arr = sectorMap.get(s.sector);
      if (arr) arr.push(s); else sectorMap.set(s.sector, [s]);
    }
    const sectors = Array.from(sectorMap.entries()).map(([name, members]) => {
      const vals = (k: string) => members.map((m) => m[k]).filter((v: any) => v != null) as number[];
      const avg = (a: number[]) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : null);
      const avgPct = avg(vals("changePct"));
      const sorted = members.slice().sort((a, b) => (b.changePct ?? -1e9) - (a.changePct ?? -1e9));
      return {
        name,
        count: members.length,
        avgPct: r2(avgPct),
        medianPct: r2(sorted.length ? sorted[Math.floor(sorted.length / 2)].changePct : null),
        advancers: members.filter((m) => (m.changePct ?? 0) > 0).length,
        decliners: members.filter((m) => (m.changePct ?? 0) < 0).length,
        avgW1: r2(avg(vals("w1"))),
        avgM1: r2(avg(vals("m1"))),
        avgM3: r2(avg(vals("m3"))),
        top: sorted[0]?.symbol ?? null,
        topPct: sorted[0]?.changePct ?? null,
      };
    }).sort((a, b) => (b.avgPct ?? -1e9) - (a.avgPct ?? -1e9));

    const eqStocks = stocks.filter((s) => s.segment === "EQ");
    const adv = eqStocks.filter((s) => (s.changePct ?? 0) > 0).length;
    const dec = eqStocks.filter((s) => (s.changePct ?? 0) < 0).length;
    const unch = eqStocks.length - adv - dec;
    const stocksSorted = stocks.slice().sort((a, b) => (b.changePct ?? -1e9) - (a.changePct ?? -1e9));
    const watchRows = watchlist.map((sym) => {
      const s = stocks.find((x) => x.symbol === sym);
      return s ? { symbol: s.symbol, name: s.name, ltp: s.ltp, changePct: s.changePct, sector: s.sector, available: s.available } : { symbol: sym, name: sym, ltp: null, changePct: null, sector: null, available: false };
    });

    const sourceList = Array.from(sources).sort();
    return ok({
      meta: {
        generatedAt: new Date().toISOString(),
        dataLabel: sourceList.length ? sourceList.join(" + ") : "DATA UNAVAILABLE",
        sources: sourceList,
        latestBarTs,
        barCount: dayBars.length,
        instrumentCount: instruments.length,
        note: "All prices are last stored daily bars from Alpha OS (labelled MOCK). This is research data, not a live market feed.",
      },
      session: istSession(),
      indices,
      stocks: stocksSorted,
      watchlist: watchRows,
      sectors,
      breadth: { advances: adv, declines: dec, unchanged: unch, total: eqStocks.length, advPct: eqStocks.length ? Math.round((adv / eqStocks.length) * 100) : 0 },
    });
  } catch (e) {
    return handleError(e);
  }
}
