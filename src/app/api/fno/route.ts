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
    const [metrics, liquidity] = await Promise.all([
      runEngine<any>("fno.chain_metrics", { chain: chain.chain, spot: chain.spot }, 30_000),
      runEngine<any>("fno.liquidity", { chain: chain.chain }, 30_000),
    ]);
    await audit("SYSTEM", "FNO_CHAIN_VIEWED", "Instrument", inst.id,
      `Chain metrics generated for ${symbol} (source ${chain.source})`, {});
    return ok({
      symbol, spot: chain.spot, expiry: chain.expiry,
      metrics, liquidity,
      chain: chain.chain.map((c: any) => ({ ...c, lotSize: inst.lotSize })),
      source: chain.source, label: "MOCK",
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
