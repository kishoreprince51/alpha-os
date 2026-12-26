/**
 * Paper charge estimate — pre-trade statutory charge estimate for the order ticket.
 *
 * Delegates the calculation to the deterministic Python engine (`paper.charges`)
 * so the date-aware NSE charge schedule stays in one place. Nothing here is an
 * actual broker charge; the response is explicitly labelled SIMULATED ESTIMATE.
 */
import { ownerGuard } from "@/lib/auth";
import { ok, fail, handleError, readJson } from "@/lib/api";
import { runEngine } from "@/lib/engine";

export const runtime = "nodejs"; // Prisma + Python engine require Node APIs

export async function POST(req: Request) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const body = await readJson(req);
    const side = String(body.side || "").toUpperCase();
    const qty = Number(body.qty || 0);
    const price = Number(body.price || 0);
    if (!["BUY", "SELL"].includes(side) || !Number.isInteger(qty) || qty <= 0 || !(price > 0)) {
      return fail("BAD_REQUEST", "need { side: BUY|SELL, qty: positive integer, price: positive number }", 400);
    }
    const product = body.product === "DELIVERY" ? "DELIVERY" : "INTRADAY";
    const segmentRaw = String(body.segment || "EQ").toUpperCase();
    const segment = ["EQ", "FUT", "OPT"].includes(segmentRaw) ? segmentRaw : "EQ";
    const tradeDate = body.tradeDate
      ? String(body.tradeDate).slice(0, 10)
      : new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
    const charges = await runEngine<Record<string, unknown>>(
      "paper.charges",
      { side, qty, price, product, segment, trade_date: tradeDate },
      20_000,
    );
    return ok({
      side,
      qty,
      price,
      product,
      segment,
      tradeDate,
      notional: Math.round(qty * price * 100) / 100,
      charges,
      note: "SIMULATED ESTIMATE — date-aware NSE statutory charge schedule from the deterministic engine (paper.charges). Not an actual broker charge.",
    });
  } catch (e) {
    return handleError(e);
  }
}
