import { ownerGuard } from "@/lib/auth";
import { db } from "@/lib/db";
import { ok, fail, handleError } from "@/lib/api";
import { runEngine } from "@/lib/engine";
import { getBars } from "@/lib/prices";
export const runtime = "nodejs"; // Prisma + Python engine require Node APIs

export async function GET() {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const [nifty, vix] = await Promise.all([
      db.instrument.findUnique({ where: { symbol: "NIFTY50" } }),
      db.instrument.findUnique({ where: { symbol: "INDIAVIX" } }),
    ]);
    if (!nifty) return fail("DATA_ERROR", "NIFTY50 missing", 500);
    const [niftyBars, vixBars] = await Promise.all([
      getBars(nifty.id, "1d", 400),
      vix ? getBars(vix.id, "1d", 400) : Promise.resolve([]),
    ]);
    const regime = await runEngine<any>("regime.classify", { index_bars: niftyBars, vix_bars: vixBars }, 60_000);
    return ok({
      ...regime,
      label: "MOCK index data",
      note: "Regime labels describe past structure statistically; they never predict future returns.",
    });
  } catch (e) {
    return handleError(e);
  }
}
