import { ownerGuard } from "@/lib/auth";
import { db } from "@/lib/db";
import { ok, fail, handleError, readJson } from "@/lib/api";
import { audit } from "@/lib/audit";
import { runEngine } from "@/lib/engine";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * SMC detection endpoint.
 *
 * POST accepts either:
 *   - { bars: [...], instrument?, exchange?, timeframe?, source?, params? }  (direct)
 *   - { symbol, days? }  (loads bars from stored price history)
 *
 * Runs the deterministic SMC engine (smc.detect) and returns events.
 */
export async function POST(req: Request) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const body = await readJson(req);

    // Direct-bars path
    if (Array.isArray(body.bars)) {
      const bars = body.bars;
      if (!bars.length) return fail("BAD_REQUEST", "bars array is required");
      const instrument = String(body.instrument || "").trim();
      const exchange = String(body.exchange || "").trim();
      const timeframe = String(body.timeframe || "1d").trim();
      const source = String(body.source || "USER").trim();

      const data = await runEngine<any>("smc.detect", {
        bars,
        instrument,
        exchange,
        timeframe,
        source,
        params: body.params ?? {},
      }, 60_000);

      try {
        await audit("USER", "SMC_DETECTED", "SMC", `${instrument}:${timeframe}`, `Detected SMC structures`, {
          instrument, exchange, timeframe, source, count: data?.swings?.length ?? 0,
        });
      } catch { /* audit best-effort */ }

      return ok({ instrument, exchange, timeframe, source, result: data });
    }

    // Symbol-based path (load from DB)
    const symbol = String(body.symbol || "").toUpperCase();
    if (!symbol) return fail("BAD_REQUEST", "symbol or bars required");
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
      return fail("INSUFFICIENT_DATA", `${symbol} has insufficient stored bars (>=20 required). Sync history first.`, 422);
    }
    const result = await runEngine<any>("smc.detect", {
      bars: engineBars,
      timeframe: "1d",
      instrument: symbol,
      source,
    }, 120_000);
    try {
      await audit("USER", "SMC_DETECTED", "SMC", `${symbol}:1d`, `Detected SMC structures`, {
        instrument: symbol, source, count: result?.swings?.length ?? 0,
      });
    } catch { /* audit best-effort */ }
    return ok({ symbol, source, result });
  } catch (e) {
    return handleError(e);
  }
}

export async function GET() {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const rows = await db.auditLog.findMany({
      where: { action: "SMC_DETECTED" },
      orderBy: { ts: "desc" },
      take: 20,
    });
    return ok({ recent: rows });
  } catch (e) {
    return handleError(e);
  }
}