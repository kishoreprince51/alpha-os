import { ownerGuard } from "@/lib/auth";
import { ok, fail, handleError, readJson } from "@/lib/api";
import { calcSizing } from "@/lib/decision";
import { getRiskConfig, computeAccountState } from "@/lib/risklib";
import { audit } from "@/lib/audit";
export const runtime = "nodejs"; // Prisma + Python engine require Node APIs

/** POSITION SIZING CALCULATOR — deterministic risk-based sizing with all the
 * adjustments (costs, margin, liquidity, concentration, freeze) visible.
 * Defaults pull equity/risk fraction from the live RiskConfig so the desk
 * calculator matches the account, never fabricates it. */
export async function POST(req: Request) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const body = await readJson(req);
    const entry = Number(body.entry);
    const stop = Number(body.stop);
    if (!entry || !stop || !Number.isFinite(entry) || !Number.isFinite(stop)) {
      return fail("BAD_REQUEST", "need { entry, stop } (finite positive numbers)");
    }
    const cfg = await getRiskConfig();
    const acct = await computeAccountState();
    const out = await calcSizing({
      equity: Number(body.equity ?? acct.equity),
      risk_fraction_pct: Number(body.risk_fraction_pct ?? cfg.maxRiskPerTradePct),
      entry, stop,
      side: String(body.side || "BUY").toUpperCase(),
      lot_size: Number(body.lot_size ?? 1),
      point_value: Number(body.point_value ?? 1),
      contract_multiplier: body.contract_multiplier != null ? Number(body.contract_multiplier) : undefined,
      product: String(body.product || "EQ").toUpperCase(),
      tick_size: Number(body.tick_size ?? 0.05),
      freeze_qty: body.freeze_qty != null ? Number(body.freeze_qty) : undefined,
      spread_bps: Number(body.spread_bps ?? 6),
      slippage_bps: Number(body.slippage_bps ?? 5),
      available_cash: Number(body.available_cash ?? acct.cash),
      margin_requirement_per_unit: body.margin_requirement_per_unit != null ? Number(body.margin_requirement_per_unit) : undefined,
      adv_value: body.adv_value != null ? Number(body.adv_value) : undefined,
      max_participation_pct: Number(body.max_participation_pct ?? 1),
      max_single_stock_pct: Number(body.max_single_stock_pct ?? cfg.maxSingleStockPct),
      atr_pct: body.atr_pct != null ? Number(body.atr_pct) : undefined,
      mode: String(body.mode || "FIXED_FRACTIONAL").toUpperCase(),
      policy: body.policy ?? {},
    });
    await audit("USER", "SIZING_CALCULATED", "RiskConfig", "default",
      `sizing calc ${body.side || "BUY"} entry ₹${entry}/SL ₹${stop} → qty ${out.qty}`, {});
    return ok(out);
  } catch (e) {
    return handleError(e);
  }
}
