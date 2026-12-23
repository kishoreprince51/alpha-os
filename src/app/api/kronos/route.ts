import { ownerGuard } from "@/lib/auth";
/** On-demand Kronos forecast (the Kronos specialist's desk tool). */
import { db } from "@/lib/db";
import { runEngine } from "@/lib/engine";
import { getBars } from "@/lib/prices";
import { ok, fail, handleError } from "@/lib/api";
export const runtime = "nodejs"; // Prisma + Python engine require Node APIs

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const url = new URL(req.url);
    const symbol = (url.searchParams.get("symbol") ?? "NIFTY50").toUpperCase();
    const horizon = Math.min(Math.max(parseInt(url.searchParams.get("horizon") ?? "5", 10) || 5, 1), 20);
    const inst = await db.instrument.findUnique({ where: { symbol } });
    if (!inst) return fail("INSTRUMENT_NOT_FOUND", `unknown symbol ${symbol}`, 404);
    const bars = await getBars(inst.id, "1d", 180);
    if (bars.length < 30) return fail("INSUFFICIENT_DATA", `${bars.length} bars available, need >= 30`, 422);
    const fc = await runEngine<any>("kronos.forecast", { symbol, bars, horizon, source: "MIXED" }, 60_000);
    await db.kronosForecastRow.create({
      data: {
        symbol, backend: fc.backend, modelVersion: fc.model_version, horizon: fc.horizon_bars,
        forecastJson: JSON.stringify(fc),
        inputStart: new Date(fc.input.first_ts), inputEnd: new Date(fc.input.last_ts),
      },
    });
    return ok({ forecast: fc });
  } catch (e) {
    return handleError(e);
  }
}
