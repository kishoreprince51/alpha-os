import { ownerGuard } from "@/lib/auth";
import { db } from "@/lib/db";
import { ok, fail, handleError, readJson } from "@/lib/api";
import { runEngine } from "@/lib/engine";
import { getBars } from "@/lib/prices";
export const runtime = "nodejs";

export async function POST(req: Request) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const body = await readJson(req);
    const symbol = String(body.symbol || "").toUpperCase();
    if (!symbol) return fail("BAD_REQUEST", "symbol required");
    const days = Math.min(Number(body.days ?? 365), 1500);
    const from = new Date(Date.now() - days * 86400_000);
    const inst = await db.instrument.findUnique({ where: { symbol } });
    let engineBars: any[] = [];
    let source = "MOCK";
    if (inst) {
      const bars = await db.priceBar.findMany({
        where: { instrumentId: inst.id, timeframe: "1d", ts: { gte: from } },
        orderBy: { ts: "asc" }, take: 2000,
      });
      if (bars.length >= 20) {
        engineBars = bars.map((b) => ({ ts: b.ts.toISOString(), o: b.open, h: b.high, l: b.low, c: b.close, v: b.volume }));
        source = [...new Set(bars.map((b) => b.source))].join("+") || "DB";
      }
    }
    if (engineBars.length < 20) {
      // fall back to mock generator via engine not available; return honest empty
      return fail("INSUFFICIENT_DATA", `${symbol} has insufficient stored bars (>=20 required). Sync history first.`, 422);
    }
    const result = await runEngine<any>("smc.detect", {
      bars: engineBars,
      timeframe: "1d",
      instrument: symbol,
      source,
    }, 120_000);
    return ok({ symbol, source, result });
  } catch (e) {
    return handleError(e);
  }
}
