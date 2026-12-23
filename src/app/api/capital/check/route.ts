import { ownerGuard } from "@/lib/auth";
import { ok, fail, handleError, readJson } from "@/lib/api";
import { checkCapitalOrder, type CapitalOrderRequest } from "@/lib/capital";
export const runtime = "nodejs";

/** Dry-run pre-trade capital validation (equity, futures, options, multi-leg).
 * Never places an order; returns the exact checks and rejection reason. */
export async function POST(req: Request) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const body = await readJson(req);
    const symbol = String(body.symbol || "").toUpperCase();
    if (!symbol) return fail("BAD_REQUEST", "symbol is required", 400);
    const cls = String(body.instrumentClass || "EQUITY").toUpperCase();
    if (!["EQUITY", "FUTURE", "OPTION", "MULTI_LEG"].includes(cls)) {
      return fail("BAD_REQUEST", "instrumentClass must be EQUITY | FUTURE | OPTION | MULTI_LEG", 400);
    }
    const reqBody: CapitalOrderRequest = {
      instrumentClass: cls as CapitalOrderRequest["instrumentClass"],
      symbol,
      side: body.side ? String(body.side).toUpperCase() as "BUY" | "SELL" : undefined,
      qty: body.qty != null ? Number(body.qty) : undefined,
      price: body.price != null ? Number(body.price) : undefined,
      lotSize: body.lotSize != null ? Number(body.lotSize) : undefined,
      product: body.product === "DELIVERY" ? "DELIVERY" : "INTRADAY",
      stopLossPrice: body.stopLossPrice != null ? Number(body.stopLossPrice) : undefined,
      option: body.option ? String(body.option).toUpperCase() as "CE" | "PE" : undefined,
      strike: body.strike != null ? Number(body.strike) : undefined,
      legs: Array.isArray(body.legs) ? body.legs : undefined,
      isExit: body.isExit === true,
    };
    const res = await checkCapitalOrder(reqBody, {
      paperAccountId: body.paperAccountId ? String(body.paperAccountId) : undefined,
    });
    return ok(res);
  } catch (e) {
    return handleError(e);
  }
}
