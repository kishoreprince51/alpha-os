/**
 * Capital order math — deterministic, conservative, fail-closed.
 *
 * Computes for every proposed order:
 *  - gross exposure (never margin; futures use full notional),
 *  - maximum possible loss (short entries require a protective stop),
 *  - estimated statutory charges (via the Python engine paper.charges),
 *  - estimated slippage (BudgetConfig.slippageBpsPerSide),
 *  - required capital = exposure + charges + slippage.
 *
 * Options: naked short options are rejected. Multi-leg strategies are valued
 * on a payoff grid over the strike range; if exposure or max loss cannot be
 * established, the order is rejected.
 */
import "server-only";
import { runEngine } from "@/lib/engine";
import {
  dec, add, sub, mul, mulUp, bpsUp, ceil2, maxD, minD, absD, fmt4, fmt2, ZERO, type Dec,
} from "./decimal";

export type CapitalInstrumentClass = "EQUITY" | "FUTURE" | "OPTION" | "MULTI_LEG";

export interface CapitalLeg {
  option: "CE" | "PE";
  side: "BUY" | "SELL";
  strike: number;
  premium: number;
  lots: number;
  lotSize?: number;
}

export interface CapitalOrderRequest {
  instrumentClass?: CapitalInstrumentClass;
  symbol: string;
  side?: "BUY" | "SELL";
  qty?: number;
  price?: number;
  lotSize?: number;
  product?: "INTRADAY" | "DELIVERY";
  stopLossPrice?: number;
  option?: "CE" | "PE";
  strike?: number;
  legs?: CapitalLeg[];
  isExit?: boolean;
}

export interface CapitalComputation {
  ok: boolean;
  code?: string;
  detail?: string;
  instrumentClass: CapitalInstrumentClass;
  exit: boolean;
  exposure: Dec;
  maxLoss: Dec;
  maxLossWithCosts: Dec;
  required: Dec;
  chargesEstimate: Dec;
  slippageEstimate: Dec;
  tradedValue: Dec;
  breakdown: Record<string, unknown>;
}

function todayIST(): string {
  return new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
}

async function chargeForLeg(
  side: "BUY" | "SELL", qty: number, price: number, product: string, segment: "EQ" | "FUT" | "OPT",
): Promise<Dec> {
  try {
    const res = await runEngine<any>("paper.charges", {
      side, qty, price, product, segment, trade_date: todayIST(),
    }, 20_000);
    if (!res || typeof res.total !== "number" || !Number.isFinite(res.total)) {
      throw new Error("engine returned no charge total");
    }
    return dec(res.total);
  } catch (e) {
    throw new Error(`CHARGE_ESTIMATE_UNAVAILABLE: ${(e as Error).message}`);
  }
}

function validPrice(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v) && v > 0 && v <= 1e9;
}
function validQty(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v) && v > 0 && Math.floor(v) === v;
}

function fail(cls: CapitalInstrumentClass, code: string, detail: string): CapitalComputation {
  return {
    ok: false, code, detail, instrumentClass: cls, exit: false,
    exposure: ZERO, maxLoss: ZERO, maxLossWithCosts: ZERO, required: ZERO,
    chargesEstimate: ZERO, slippageEstimate: ZERO, tradedValue: ZERO, breakdown: {},
  };
}

/** Estimate charges for the request using the deterministic engine. Throws
 * CHARGE_ESTIMATE_UNAVAILABLE when the estimate cannot be produced. */
export async function estimateCharges(req: CapitalOrderRequest): Promise<Dec> {
  const cls = req.instrumentClass ?? "EQUITY";
  if (cls === "EQUITY") {
    if (!validQty(req.qty) || !validPrice(req.price) || (req.side !== "BUY" && req.side !== "SELL")) {
      throw new Error("INVALID_ORDER");
    }
    return chargeForLeg(req.side, req.qty, req.price, req.product ?? "INTRADAY", "EQ");
  }
  if (cls === "FUTURE") {
    if (!validQty(req.qty) || !validPrice(req.price) || (req.side !== "BUY" && req.side !== "SELL")) {
      throw new Error("INVALID_ORDER");
    }
    const lot = validQty(req.lotSize) ? req.lotSize : 1;
    return chargeForLeg(req.side, req.qty * lot, req.price, "INTRADAY", "FUT");
  }
  if (cls === "OPTION") {
    if (!validQty(req.qty) || !validPrice(req.price) || (req.side !== "BUY" && req.side !== "SELL")) {
      throw new Error("INVALID_ORDER");
    }
    const lot = validQty(req.lotSize) ? req.lotSize : 1;
    return chargeForLeg(req.side, req.qty * lot, req.price, "INTRADAY", "OPT");
  }
  // MULTI_LEG
  const legs = req.legs ?? [];
  if (!Array.isArray(legs) || legs.length === 0) throw new Error("INVALID_ORDER");
  let total = ZERO;
  for (const leg of legs) {
    if (!leg || (leg.option !== "CE" && leg.option !== "PE") || (leg.side !== "BUY" && leg.side !== "SELL")) {
      throw new Error("INVALID_ORDER");
    }
    if (!validQty(leg.lots) || !validPrice(leg.premium) || !validPrice(leg.strike)) throw new Error("INVALID_ORDER");
    const lot = validQty(leg.lotSize) ? leg.lotSize : validQty(req.lotSize) ? req.lotSize : 1;
    total = add(total, await chargeForLeg(leg.side, leg.lots * lot, leg.premium, "INTRADAY", "OPT"));
  }
  return total;
}

/** Pure order math given an already-estimated charge total. */
export function computeOrderCapital(
  req: CapitalOrderRequest,
  opts: { charges: Dec; slippageBps: number },
): CapitalComputation {
  const cls = req.instrumentClass ?? "EQUITY";
  const charges = opts.charges;
  const slipBps = opts.slippageBps;

  if (cls === "EQUITY") {
    if (req.side !== "BUY" && req.side !== "SELL") return fail(cls, "INVALID_ORDER", "side must be BUY or SELL");
    if (!validQty(req.qty)) return fail(cls, "INVALID_ORDER", "qty must be a positive whole number");
    if (!validPrice(req.price)) return fail(cls, "INVALID_ORDER", "price must be a positive finite number");
    const qty = dec(req.qty);
    const price = dec(req.price);
    const value = mul(price, qty);
    const slippage = bpsUp(value, slipBps);
    if (req.isExit) {
      return {
        ok: true, instrumentClass: cls, exit: true, exposure: ZERO, maxLoss: ZERO,
        maxLossWithCosts: add(charges, slippage), required: ZERO,
        chargesEstimate: charges, slippageEstimate: slippage, tradedValue: value,
        breakdown: { value: fmt4(value), note: "exit order — releases invested capital, no new reservation" },
      };
    }
    let maxLoss: Dec;
    if (req.side === "BUY") {
      maxLoss = value;
    } else {
      if (!validPrice(req.stopLossPrice) || req.stopLossPrice <= req.price) {
        return fail(cls, "MAX_LOSS_UNBOUNDED", "short equity entry requires a protective stop-loss above the entry price");
      }
      maxLoss = mul(sub(dec(req.stopLossPrice), price), qty);
    }
    const required = add(add(value, charges), slippage);
    return {
      ok: true, instrumentClass: cls, exit: false, exposure: value, maxLoss,
      maxLossWithCosts: add(add(maxLoss, charges), slippage), required,
      chargesEstimate: charges, slippageEstimate: slippage, tradedValue: value,
      breakdown: { value: fmt4(value), side: req.side, stopLossPrice: req.stopLossPrice ?? null },
    };
  }

  if (cls === "FUTURE") {
    if (req.side !== "BUY" && req.side !== "SELL") return fail(cls, "INVALID_ORDER", "side must be BUY or SELL");
    if (!validQty(req.qty)) return fail(cls, "INVALID_ORDER", "qty (lots) must be a positive whole number");
    if (!validPrice(req.price)) return fail(cls, "INVALID_ORDER", "price must be a positive finite number");
    const lot = validQty(req.lotSize) ? req.lotSize : 1;
    const units = dec(req.qty * lot);
    const price = dec(req.price);
    const notional = mul(price, units);
    const slippage = bpsUp(notional, slipBps);
    if (req.isExit) {
      return {
        ok: true, instrumentClass: cls, exit: true, exposure: ZERO, maxLoss: ZERO,
        maxLossWithCosts: add(charges, slippage), required: ZERO,
        chargesEstimate: charges, slippageEstimate: slippage, tradedValue: notional,
        breakdown: { notional: fmt4(notional), note: "exit order — releases invested capital, no new reservation" },
      };
    }
    let maxLoss: Dec;
    if (req.side === "BUY") {
      maxLoss = notional;
    } else {
      if (!validPrice(req.stopLossPrice) || req.stopLossPrice <= req.price) {
        return fail(cls, "MAX_LOSS_UNBOUNDED", "short futures entry requires a protective stop-loss above the entry price");
      }
      maxLoss = mul(sub(dec(req.stopLossPrice), price), units);
    }
    const required = add(add(notional, charges), slippage);
    return {
      ok: true, instrumentClass: cls, exit: false, exposure: notional, maxLoss,
      maxLossWithCosts: add(add(maxLoss, charges), slippage), required,
      chargesEstimate: charges, slippageEstimate: slippage, tradedValue: notional,
      breakdown: { notional: fmt4(notional), lotSize: lot, units: req.qty * lot, side: req.side, note: "gross exposure = full contract notional (margin is never treated as exposure)" },
    };
  }

  if (cls === "OPTION") {
    if (req.side !== "BUY" && req.side !== "SELL") return fail(cls, "INVALID_ORDER", "side must be BUY or SELL");
    if (req.option !== "CE" && req.option !== "PE") return fail(cls, "INVALID_ORDER", "option must be CE or PE");
    if (!validQty(req.qty)) return fail(cls, "INVALID_ORDER", "qty (lots) must be a positive whole number");
    if (!validPrice(req.price)) return fail(cls, "INVALID_ORDER", "premium must be a positive finite number");
    if (!validPrice(req.strike)) return fail(cls, "INVALID_ORDER", "strike must be a positive finite number");
    const lot = validQty(req.lotSize) ? req.lotSize : 1;
    const units = dec(req.qty * lot);
    const premiumValue = mul(dec(req.price), units);
    const slippage = bpsUp(premiumValue, slipBps);
    if (req.isExit) {
      return {
        ok: true, instrumentClass: cls, exit: true, exposure: ZERO, maxLoss: ZERO,
        maxLossWithCosts: add(charges, slippage), required: ZERO,
        chargesEstimate: charges, slippageEstimate: slippage, tradedValue: premiumValue,
        breakdown: { premiumValue: fmt4(premiumValue), note: "exit order — releases invested capital, no new reservation" },
      };
    }
    if (req.side === "SELL") {
      return fail(cls, "UNCOVERED_SHORT_OPTION", "naked short option positions are prohibited — short option legs must be covered by a long leg in a multi-leg strategy");
    }
    const required = add(add(premiumValue, charges), slippage);
    return {
      ok: true, instrumentClass: cls, exit: false, exposure: premiumValue, maxLoss: premiumValue,
      maxLossWithCosts: add(add(premiumValue, charges), slippage), required,
      chargesEstimate: charges, slippageEstimate: slippage, tradedValue: premiumValue,
      breakdown: { premiumValue: fmt4(premiumValue), lotSize: lot, units: req.qty * lot, option: req.option, strike: req.strike, note: "long option: maximum loss = premium paid" },
    };
  }

  // MULTI_LEG
  const legs = req.legs ?? [];
  if (!Array.isArray(legs) || legs.length === 0) return fail("MULTI_LEG", "EXPOSURE_UNVERIFIABLE", "multi-leg strategy has no legs");
  const norm: Array<{ option: "CE" | "PE"; side: "BUY" | "SELL"; strike: Dec; premium: Dec; units: Dec }> = [];
  for (const leg of legs) {
    if (!leg || (leg.option !== "CE" && leg.option !== "PE") || (leg.side !== "BUY" && leg.side !== "SELL")) {
      return fail("MULTI_LEG", "EXPOSURE_UNVERIFIABLE", "multi-leg strategy contains an invalid leg");
    }
    if (!validQty(leg.lots) || !validPrice(leg.premium) || !validPrice(leg.strike)) {
      return fail("MULTI_LEG", "EXPOSURE_UNVERIFIABLE", "multi-leg leg has invalid strike/premium/lots");
    }
    const lot = validQty(leg.lotSize) ? leg.lotSize : validQty(req.lotSize) ? req.lotSize : 1;
    norm.push({ option: leg.option, side: leg.side, strike: dec(leg.strike), premium: dec(leg.premium), units: dec(leg.lots * lot) });
  }
  // uncovered short options: short units per option type must be covered by long units
  for (const opt of ["CE", "PE"] as const) {
    let longU = ZERO, shortU = ZERO;
    for (const l of norm) {
      if (l.option !== opt) continue;
      if (l.side === "BUY") longU += l.units; else shortU += l.units;
    }
    if (shortU > longU) {
      return fail("MULTI_LEG", "UNCOVERED_SHORT_OPTION", `uncovered short ${opt} leg: short ${fmt4(shortU)} units vs long ${fmt4(longU)} units`);
    }
  }
  // payoff grid over spot: 0, fractions/multiples of strikes, and every strike
  const strikes = norm.map((l) => l.strike);
  const minK = strikes.reduce((a, b) => (a < b ? a : b));
  const maxK = strikes.reduce((a, b) => (a > b ? a : b));
  const spotSet = new Set<string>();
  const addSpot = (d: Dec) => { if (d >= 0n) spotSet.add(fmt4(d)); };
  addSpot(ZERO);
  for (const k of strikes) {
    addSpot(k);
    addSpot(k / 4n);
    addSpot(k / 2n);
    addSpot((k * 3n) / 4n);
    addSpot((k * 5n) / 4n);
    addSpot((k * 3n) / 2n);
    addSpot(k * 2n);
    addSpot(k * 3n);
  }
  addSpot(minK / 2n);
  addSpot(maxK * 4n);
  let minPnl: Dec | null = null;
  let maxPnl: Dec | null = null;
  for (const s of spotSet) {
    const S = dec(s);
    let pnl = ZERO;
    for (const l of norm) {
      const intrinsic = l.option === "CE"
        ? (S > l.strike ? sub(S, l.strike) : ZERO)
        : (l.strike > S ? sub(l.strike, S) : ZERO);
      const sign = l.side === "BUY" ? 1n : -1n;
      pnl += sign * mul(sub(intrinsic, l.premium), l.units);
    }
    if (minPnl == null || pnl < minPnl) minPnl = pnl;
    if (maxPnl == null || pnl > maxPnl) maxPnl = pnl;
  }
  if (minPnl == null) return fail("MULTI_LEG", "EXPOSURE_UNVERIFIABLE", "payoff grid produced no scenarios");
  const maxLoss = minPnl < 0n ? -minPnl : ZERO;
  let netDebit = ZERO;
  let grossPremium = ZERO;
  for (const l of norm) {
    const v = mul(l.premium, l.units);
    grossPremium += v;
    netDebit += l.side === "BUY" ? v : -v;
  }
  const exposure = maxD(maxD(maxLoss, netDebit), ZERO);
  const slippage = bpsUp(grossPremium, slipBps);
  if (req.isExit) {
    return {
      ok: true, instrumentClass: "MULTI_LEG", exit: true, exposure: ZERO, maxLoss: ZERO,
      maxLossWithCosts: add(charges, slippage), required: ZERO,
      chargesEstimate: charges, slippageEstimate: slippage, tradedValue: grossPremium,
      breakdown: { note: "exit order — releases invested capital, no new reservation" },
    };
  }
  const required = add(add(exposure, charges), slippage);
  return {
    ok: true, instrumentClass: "MULTI_LEG", exit: false, exposure, maxLoss,
    maxLossWithCosts: add(add(maxLoss, charges), slippage), required,
    chargesEstimate: charges, slippageEstimate: slippage, tradedValue: grossPremium,
    breakdown: {
      legs: norm.length,
      maxLoss: fmt4(maxLoss),
      maxProfit: fmt4(maxPnl ?? ZERO),
      netDebit: fmt4(netDebit),
      grossPremium: fmt4(grossPremium),
      scenarios: spotSet.size,
      note: "most conservative exposure = max(payoff max loss, net premium debit); uncovered shorts rejected",
    },
  };
}

/** Full order math: estimate charges via engine, then compute exposure/required. */
export async function evaluateOrderMath(
  req: CapitalOrderRequest,
  slippageBps: number,
): Promise<CapitalComputation> {
  const cls = req.instrumentClass ?? "EQUITY";
  let charges: Dec;
  try {
    charges = await estimateCharges(req);
  } catch (e) {
    const msg = (e as Error).message;
    if (msg === "INVALID_ORDER") return fail(cls, "INVALID_ORDER", "order fields are invalid (side/qty/price/strike/legs)");
    return fail(cls, "CHARGE_ESTIMATE_UNAVAILABLE", msg);
  }
  return computeOrderCapital(req, { charges, slippageBps });
}

export function serializeComputation(c: CapitalComputation) {
  return {
    ok: c.ok, code: c.code ?? null, detail: c.detail ?? null,
    instrumentClass: c.instrumentClass, exit: c.exit,
    exposure: fmt2(c.exposure), maxLoss: fmt2(c.maxLoss), maxLossWithCosts: fmt2(c.maxLossWithCosts),
    required: fmt2(c.required), chargesEstimate: fmt2(c.chargesEstimate),
    slippageEstimate: fmt2(c.slippageEstimate), tradedValue: fmt2(c.tradedValue),
    breakdown: c.breakdown,
  };
}
