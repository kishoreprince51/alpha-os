import { ownerGuard } from "@/lib/auth";
import { db } from "@/lib/db";
import { getBars } from "@/lib/prices";
import { runEngine } from "@/lib/engine";
import { ok, fail, handleError, readJson } from "@/lib/api";
import { audit } from "@/lib/audit";
export const runtime = "nodejs"; // Prisma + Python engine require Node APIs

export async function GET() {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const last = await db.scanRun.findFirst({ orderBy: { ts: "desc" } });
    return ok(last ? { run: last, results: JSON.parse(last.resultsJson) } : { run: null, results: null });
  } catch (e) {
    return handleError(e);
  }
}

export async function POST(req: Request) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const body = await readJson(req);
    const t0 = Date.now();
    const stocks = await db.instrument.findMany({
      where: { segment: "EQ", isActive: true },
      select: { symbol: true, id: true },
    });
    const nifty = await db.instrument.findUnique({ where: { symbol: "NIFTY50" } });
    if (!nifty) return fail("DATA_ERROR", "index instrument missing");
    const indexBars = await getBars(nifty.id, "1d", 300);
    const universe: Array<{ symbol: string; bars: any[] }> = [];
    for (const s of stocks) {
      const bars = await getBars(s.id, "1d", 130);
      if (bars.length >= 70) universe.push({ symbol: s.symbol, bars });
    }
    const params = {
      breakout_lookback: body.breakoutLookback ?? 20,
      breakout_min_vol_ratio: body.breakoutMinVolRatio ?? 1.3,
      top_n: body.topN ?? 12,
      weights: body.weights,
    };
    const res = await runEngine<any>("scan", { universe, index_bars: indexBars, params }, 180_000);
    const run = await db.scanRun.create({
      data: {
        universeSize: universe.length,
        paramsJson: JSON.stringify(params),
        resultsJson: JSON.stringify(res),
        status: "COMPLETE",
        durationMs: Date.now() - t0,
      },
    });
    await audit("SYSTEM", "SCAN_RUN", "ScanRun", run.id,
      `Scanned ${universe.length} instruments → top ${res.results.length} candidates`, {});
    return ok({ runId: run.id, ...res });
  } catch (e) {
    return handleError(e);
  }
}
