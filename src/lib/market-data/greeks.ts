/**
 * F&O DATA AGENT — option Greeks calculator (Black-Scholes).
 *
 * Every output is DERIVED, never presented as provider-supplied. The pricing
 * model, assumptions, risk-free rate and dividend assumptions are recorded
 * alongside the numbers, with input timestamps preserved.
 */

export interface GreeksAssumptions {
  model: "BLACK_SCHOLES_1973";
  riskFreeRate: number; // annualised, continuous compounding
  dividendYield: number; // annualised continuous (index assumption)
  valuationDate: string; // ISO
  interestRateSource: string;
  dividendNote: string;
}

export const DEFAULT_ASSUMPTIONS: GreeksAssumptions = {
  model: "BLACK_SCHOLES_1973",
  riskFreeRate: Number(process.env.MD_RISK_FREE_RATE ?? 0.065) || 0.065,
  dividendYield: Number(process.env.MD_DIVIDEND_YIELD ?? 0.012) || 0.012,
  valuationDate: new Date().toISOString(),
  interestRateSource: "configurable assumption (default 6.5% p.a.) — NOT a market quote",
  dividendNote: "flat continuous dividend-yield assumption (default 1.2% p.a.) — index-level approximation, not company-specific",
};

export interface GreeksResult {
  derived: true;
  model: string;
  delta: number | null;
  gamma: number | null;
  theta: number | null; // per calendar day
  vega: number | null; // per 1 vol point (1%)
  rho: number | null;
  assumptions: GreeksAssumptions;
  inputs: {
    spot: number;
    strike: number;
    expiry: string;
    yearsToExpiry: number;
    volatility: number; // decimal
    volatilityIsDerived: boolean; // true when IV was backed out from price
    exchangeTs: string | null;
  };
}

function normCdf(x: number): number {
  // Abramowitz & Stegun 7.1.26
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * ax);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-ax * ax);
  return 0.5 * (1 + sign * y);
}

function normPdf(x: number): number {
  return Math.exp(-0.5 * x * x) / Math.sqrt(2 * Math.PI);
}

/** Black-Scholes price for a CE/PE. */
export function bsPrice(
  type: "CE" | "PE", S: number, K: number, T: number, r: number, q: number, sigma: number,
): number {
  if (T <= 0 || sigma <= 0) return type === "CE" ? Math.max(0, S - K) : Math.max(0, K - S);
  const sqrtT = Math.sqrt(T);
  const d1 = (Math.log(S / K) + (r - q + 0.5 * sigma * sigma) * T) / (sigma * sqrtT);
  const d2 = d1 - sigma * sqrtT;
  if (type === "CE") return S * Math.exp(-q * T) * normCdf(d1) - K * Math.exp(-r * T) * normCdf(d2);
  return K * Math.exp(-r * T) * normCdf(-d2) - S * Math.exp(-q * T) * normCdf(-d1);
}

/** Full Greeks set. Returns nulls (not fabrications) when inputs are unusable. */
export function computeGreeks(opts: {
  type: "CE" | "PE";
  spot: number;
  strike: number;
  expiry: Date;
  exchangeTs?: Date | null;
  volatility?: number | null; // provider IV (decimal) if available
  optionPrice?: number | null; // used to derive IV when provider IV missing
  now?: Date;
  assumptions?: Partial<GreeksAssumptions>;
}): GreeksResult {
  const now = opts.now ?? new Date();
  const a: GreeksAssumptions = { ...DEFAULT_ASSUMPTIONS, ...opts.assumptions, valuationDate: now.toISOString() };
  const T = (opts.expiry.getTime() - now.getTime()) / (365 * 24 * 3600_000);
  const inputs = {
    spot: opts.spot,
    strike: opts.strike,
    expiry: opts.expiry.toISOString(),
    yearsToExpiry: Math.round(T * 100000) / 100000,
    volatility: 0,
    volatilityIsDerived: false,
    exchangeTs: opts.exchangeTs?.toISOString() ?? null,
  };

  const unusable = (why: string): GreeksResult => ({
    derived: true,
    model: "BLACK_SCHOLES_1973",
    delta: null, gamma: null, theta: null, vega: null, rho: null,
    assumptions: { ...a, dividendNote: `${a.dividendNote} | UNSUITABLE: ${why}` },
    inputs,
  });

  if (!(opts.spot > 0) || !(opts.strike > 0)) return unusable("spot/strike not positive");
  if (T <= 0) return unusable("contract expired");

  let sigma = opts.volatility ?? null;
  if (sigma == null || sigma <= 0) {
    if (opts.optionPrice != null && opts.optionPrice > 0) {
      sigma = impliedVol(opts.type, opts.spot, opts.strike, T, a.riskFreeRate, a.dividendYield, opts.optionPrice);
      if (sigma != null) inputs.volatilityIsDerived = true;
    }
  }
  if (sigma == null || sigma <= 0) return unusable("no usable volatility (provider IV missing, derivation failed)");
  inputs.volatility = Math.round(sigma * 10000) / 10000;

  const sqrtT = Math.sqrt(T);
  const d1 = (Math.log(opts.spot / opts.strike) + (a.riskFreeRate - a.dividendYield + 0.5 * sigma * sigma) * T) / (sigma * sqrtT);
  const d2 = d1 - sigma * sqrtT;
  const discR = Math.exp(-a.riskFreeRate * T);
  const discQ = Math.exp(-a.dividendYield * T);

  const delta = opts.type === "CE" ? discQ * normCdf(d1) : discQ * (normCdf(d1) - 1);
  const gamma = discQ * normPdf(d1) / (opts.spot * sigma * sqrtT);
  const vega = opts.spot * discQ * normPdf(d1) * sqrtT / 100; // per 1 vol point
  const thetaYear =
    opts.type === "CE"
      ? -opts.spot * discQ * normPdf(d1) * sigma / (2 * sqrtT)
        - a.riskFreeRate * opts.strike * discR * normCdf(d2)
        + a.dividendYield * opts.spot * discQ * normCdf(d1)
      : -opts.spot * discQ * normPdf(d1) * sigma / (2 * sqrtT)
        + a.riskFreeRate * opts.strike * discR * normCdf(-d2)
        - a.dividendYield * opts.spot * discQ * normCdf(-d1);
  const theta = thetaYear / 365; // per calendar day
  const rho =
    (opts.type === "CE" ? opts.strike * T * discR * normCdf(d2) : -opts.strike * T * discR * normCdf(-d2)) / 100; // per 1% rate

  const r2 = (x: number) => Math.round(x * 100000) / 100000;
  return {
    derived: true,
    model: "BLACK_SCHOLES_1973",
    delta: r2(delta), gamma: r2(gamma), theta: r2(theta), vega: r2(vega), rho: r2(rho),
    assumptions: a,
    inputs,
  };
}

/** Newton-Raphson implied vol (bounded, 60 iterations). */
export function impliedVol(
  type: "CE" | "PE", S: number, K: number, T: number, r: number, q: number, price: number,
): number | null {
  let sigma = 0.3;
  for (let i = 0; i < 60; i++) {
    const p = bsPrice(type, S, K, T, r, q, sigma);
    const diff = p - price;
    if (Math.abs(diff) < 1e-6) return sigma;
    const sqrtT = Math.sqrt(T);
    const d1 = (Math.log(S / K) + (r - q + 0.5 * sigma * sigma) * T) / (sigma * sqrtT);
    const vega = S * Math.exp(-q * T) * normPdf(d1) * sqrtT;
    if (vega < 1e-10) break;
    let next = sigma - diff / vega;
    if (!isFinite(next) || next <= 0.001) next = 0.001;
    if (next > 5) next = 5;
    if (Math.abs(next - sigma) < 1e-8) { sigma = next; break; }
    sigma = next;
  }
  const final = bsPrice(type, S, K, T, r, q, sigma);
  return Math.abs(final - price) / price < 0.02 ? sigma : null;
}

/** Next weekly + monthly expiry candidates for an index (DERIVED schedule —
 * exchange holiday shifts are NOT modelled; contracts must be re-validated
 * against a real chain source when one becomes available). */
export function deriveExpiryCandidates(now: Date, count = 4): Date[] {
  const out: Date[] = [];
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  // next Thursday (NSE weekly expiry convention) — labelled DERIVED
  const day = d.getUTCDay();
  const delta = (4 - day + 7) % 7; // 4 = Thursday
  d.setUTCDate(d.getUTCDate() + delta);
  for (let i = 0; i < count; i++) {
    // expiry at 15:30 IST expressed in UTC
    out.push(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 7 * i, 10, 0, 0)));
  }
  return out;
}
