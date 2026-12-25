import { ownerGuard } from "@/lib/auth";
import { db } from "@/lib/db";
import { ok, fail, handleError, readJson } from "@/lib/api";
import { runEngine } from "@/lib/engine";
import { getLastLabeledPrice } from "@/lib/prices";
import { audit } from "@/lib/audit";
export const runtime = "nodejs"; // Prisma + Python engine require Node APIs

export async function GET(req: Request) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const url = new URL(req.url);
    const symbol = (url.searchParams.get("symbol") || "NIFTY50").toUpperCase();
    const inst = await db.instrument.findUnique({ where: { symbol } });
    if (!inst) return fail("INSTRUMENT_NOT_FOUND", symbol, 404);
    if (!inst.hasFno) return fail("NO_FNO", `${symbol} has no labeled F&O data in v1`, 404);
    const lp = await getLastLabeledPrice(inst.id);
    if (!lp) return fail("PRICE_UNAVAILABLE", symbol, 503);
    const chain = await runEngine<any>("mock.chain", { symbol, spot: lp.price }, 60_000);
    const expiries: string[] = [...new Set<string>((chain.chain as any[]).map((c) => String(c.expiry)))];
    const requestedExpiry = url.searchParams.get("expiry");
    const filtered = requestedExpiry
      ? chain.chain.filter((c: any) => String(c.expiry) === requestedExpiry || String(c.expiry).slice(0, 10) === requestedExpiry)
      : chain.chain;
    if (!filtered.length) {
      return fail("NO_EXPIRY", `no contracts for expiry ${requestedExpiry}; available: ${expiries.join(", ")}`, 404);
    }
    const metrics = await runEngine<any>("fno.chain_metrics", { chain: filtered, spot: chain.spot }, 30_000);
    const [liquidity, maxPain, oiBuildup, ivAnalytics] = await Promise.all([
      runEngine<any>("fno.liquidity", { chain: filtered }, 30_000),
      runEngine<any>("fno.max_pain", { chain: filtered }, 30_000),
      runEngine<any>("fno.oi_buildup", { chain: filtered }, 30_000),
      runEngine<any>("fno.iv_stats", { atm_iv_history: null, current_atm_iv: metrics.atm_iv, chain: filtered }, 30_000),
    ]);
    await audit("SYSTEM", "FNO_CHAIN_VIEWED", "Instrument", inst.id,
      `Chain metrics generated for ${symbol} (source ${chain.source})`, {});
    return ok({
      symbol, spot: chain.spot, expiry: requestedExpiry || chain.expiry,
      expiries, selectedExpiry: requestedExpiry || chain.expiry,
      metrics, liquidity, maxPain, oiBuildup, ivAnalytics,
      chain: filtered.map((c: any) => ({ ...c, lotSize: inst.lotSize })),
      source: chain.source,
      label: chain.source === "MOCK" ? "SIMULATED" : "UNKNOWN",
      dataSourceClass: chain.source === "MOCK" ? "SIMULATED" : "UNKNOWN",
      notice: chain.note,
    });
  } catch (e) {
    return handleError(e);
  }
}

export async function POST(req: Request) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const body = await readJson(req);
    const legs = Array.isArray(body.legs) ? body.legs : [];
    if (!legs.length) return fail("BAD_REQUEST", "legs: [{option: CE|PE|FUT, side: BUY|SELL, strike, premium, lot_size, lots}]");
    const res = await runEngine<any>("fno.payoff", { legs }, 30_000);
    await audit("USER", "FNO_PAYOFF_COMPUTED", "Payoff", null,
      `Payoff computed: ${legs.length} legs, max loss ₹${res.max_loss_in_range}`, { breakevens: res.breakevens });
    return ok(res);
  } catch (e) {
    return handleError(e);
  }
}
