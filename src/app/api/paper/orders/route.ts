import { ownerGuard } from "@/lib/auth";
import { db } from "@/lib/db";
import { ok, fail, handleError, readJson } from "@/lib/api";
import { manualOrder } from "@/lib/paper";
import { placeOrder, modifyOrder, cancelOrder, type OrderType, type TrailConfig } from "@/lib/paper-orders";
import { activeScope, scopeWhere } from "@/lib/paper-accounts";
export const runtime = "nodejs"; // Prisma + Python engine require Node APIs

export async function GET(req: Request) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const url = new URL(req.url);
    const statusFilter = url.searchParams.get("status");
    const scope = await activeScope();
    const orders = await db.paperOrder.findMany({
      where: {
        ...scopeWhere(scope),
        ...(statusFilter ? { status: { in: statusFilter.split(",") } } : {}),
      },
      orderBy: { placedAt: "desc" }, take: 100,
      include: { instrument: { select: { symbol: true, name: true } } },
    });
    return ok({
      orders: orders.map((o) => ({
        id: o.id, symbol: o.instrument.symbol, side: o.side, qty: o.qty,
        filledQty: o.filledQty, orderType: o.orderType, status: o.status, source: o.source,
        limitPrice: o.limitPrice, triggerPrice: o.triggerPrice,
        stopLossPrice: o.stopLossPrice, targetPrice: o.targetPrice,
        trailConfig: o.trailConfigJson ? JSON.parse(o.trailConfigJson) : null,
        product: o.product, validity: o.validity, expiresAt: o.expiresAt,
        refPrice: o.refPrice, refPriceSource: o.refPriceSource,
        fillPrice: o.fillPrice, slippageRs: o.slippageRs,
        charges: o.chargesJson ? JSON.parse(o.chargesJson) : null,
        riskPlan: o.riskPlanJson ? JSON.parse(o.riskPlanJson) : null,
        statusHistory: o.statusHistoryJson ? JSON.parse(o.statusHistoryJson) : [],
        placedAt: o.placedAt, modifiedAt: o.modifiedAt, filledAt: o.filledAt, notes: o.notes,
      })),
      notice: "SIMULATED EXECUTION — paper fills are produced by a local model, not a broker. Every order carries a full status-history lifecycle record.",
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
    const symbol = String(body.symbol || "").toUpperCase();
    const side = String(body.side || "").toUpperCase();
    const qty = Number(body.qty || 0);
    if (!symbol || !["BUY", "SELL"].includes(side) || !Number.isInteger(qty) || qty <= 0) {
      return fail("BAD_REQUEST", "need { symbol, side: BUY|SELL, qty: positive integer }");
    }
    const orderType = String(body.orderType || "MARKET").toUpperCase() as OrderType;
    // advanced ticket (§10): LIMIT / SL / SL_M / TARGET with trailing + validity
    const trailConfig: TrailConfig | undefined = body.trailConfig?.kind
      ? { kind: body.trailConfig.kind, value: body.trailConfig.value != null ? Number(body.trailConfig.value) : undefined }
      : undefined;
    if (orderType === "MARKET" && !body.orderType) {
      // legacy simple ticket: keep the old behaviour exactly
      const res = await manualOrder(symbol, side as "BUY" | "SELL", qty);
      if (!res.ok) {
        const status = res.error === "RISK_BLOCKED" || res.error === "BUDGET_BLOCKED" || res.error === "CAPITAL_BLOCKED" ? 422 : res.error === "KILL_SWITCH_ENGAGED" ? 423 : 400;
        return fail(res.error ?? "ERROR", (res as any).detail ?? "", status, { code: (res as any).code ?? null, capital: (res as any).capital ?? null, checks: (res as any).checks ?? null });
      }
      return ok(res);
    }
    if (!["LIMIT", "SL", "SL_M", "TARGET", "MARKET"].includes(orderType)) {
      return fail("BAD_REQUEST", "orderType must be MARKET | LIMIT | SL | SL_M | TARGET");
    }
    if (["LIMIT", "SL"].includes(orderType) && body.limitPrice == null) {
      return fail("BAD_REQUEST", `${orderType} requires limitPrice`);
    }
    if (["SL", "SL_M", "TARGET"].includes(orderType) && body.triggerPrice == null) {
      return fail("BAD_REQUEST", `${orderType} requires triggerPrice`);
    }
    if (trailConfig && !["FIXED_PCT", "ATR", "SWING", "BREAK_EVEN"].includes(trailConfig.kind)) {
      return fail("BAD_REQUEST", "trailConfig.kind must be FIXED_PCT | ATR | SWING | BREAK_EVEN");
    }
    const res = await placeOrder({
      symbol,
      side: side as "BUY" | "SELL",
      qty,
      orderType,
      limitPrice: body.limitPrice != null ? Number(body.limitPrice) : undefined,
      triggerPrice: body.triggerPrice != null ? Number(body.triggerPrice) : undefined,
      stopLossPrice: body.stopLossPrice != null ? Number(body.stopLossPrice) : undefined,
      targetPrice: body.targetPrice != null ? Number(body.targetPrice) : undefined,
      trailConfig,
      product: body.product === "DELIVERY" ? "DELIVERY" : "INTRADAY",
      validity: body.validity === "GTC" ? "GTC" : "DAY",
      note: body.note ? String(body.note).slice(0, 400) : undefined,
    });
    if (!res.ok) {
      const status = res.error === "RISK_BLOCKED" || res.error === "BUDGET_BLOCKED" || res.error === "CAPITAL_BLOCKED" || res.error === "PRICE_STALE" ? 422
        : res.error === "KILL_SWITCH_ENGAGED" ? 423
        : res.error === "PRICE_UNAVAILABLE" ? 503 : 400;
      return fail(res.error ?? "ERROR", (res as any).detail ?? "", status, { code: (res as any).code ?? null, capital: (res as any).capital ?? null, checks: (res as any).checks ?? null });
    }
    return ok(res);
  } catch (e) {
    return handleError(e);
  }
}

export async function PATCH(req: Request) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const body = await readJson(req);
    const id = String(body.id || "");
    if (!id) return fail("BAD_REQUEST", "need { id }");
    const patch: any = {};
    if (body.qty != null) patch.qty = Number(body.qty);
    if (body.limitPrice != null) patch.limitPrice = Number(body.limitPrice);
    if (body.triggerPrice != null) patch.triggerPrice = Number(body.triggerPrice);
    if (body.validity) patch.validity = body.validity === "GTC" ? "GTC" : "DAY";
    for (const k of ["qty", "limitPrice", "triggerPrice"] as const) {
      if (patch[k] != null && (!Number.isFinite(patch[k]) || patch[k] <= 0 || patch[k] > 1e9)) {
        return fail("INVALID_PRICE", `${k} must be a positive finite number`, 400);
      }
    }
    const res = await modifyOrder(id, patch);
    if (!res.ok) return fail(res.error ?? "ERROR", (res as any).detail ?? "", res.error === "CAPITAL_BLOCKED" ? 422 : 400, { code: (res as any).code ?? null });
    return ok(res);
  } catch (e) {
    return handleError(e);
  }
}

export async function DELETE(req: Request) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const body = await readJson(req);
    const id = String(body.id || "");
    if (!id) return fail("BAD_REQUEST", "need { id }");
    const res = await cancelOrder(id, body.note ? String(body.note) : undefined);
    if (!res.ok) return fail(res.error ?? "ERROR", (res as any).detail ?? "", 400);
    return ok(res);
  } catch (e) {
    return handleError(e);
  }
}
