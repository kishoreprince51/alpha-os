/**
 * Deterministic fixed-point decimal arithmetic for the Capital Constitution.
 * All money is stored as BigInt in units of 0.0001 (4 decimal places).
 * No floating point is used for any capital decision.
 */
export type Dec = bigint;
export const SCALE = 10000n;
export const ZERO: Dec = 0n;

export function dec(input: string | number | bigint | null | undefined): Dec {
  if (input == null) return 0n;
  if (typeof input === "bigint") return input;
  let s: string;
  if (typeof input === "number") {
    if (!Number.isFinite(input)) throw new Error("INVALID_DECIMAL");
    s = input.toFixed(4);
  } else {
    s = input.trim().replace(/[,₹\s]/g, "");
  }
  if (!s) throw new Error("INVALID_DECIMAL");
  const m = /^([+-]?)(\d+)(?:\.(\d+))?$/.exec(s);
  if (!m) throw new Error(`INVALID_DECIMAL: ${input}`);
  const sign = m[1] === "-" ? -1n : 1n;
  const whole = BigInt(m[2]);
  const fracRaw = m[3] ?? "";
  const frac4 = (fracRaw + "0000").slice(0, 4);
  let frac = BigInt(frac4);
  if (fracRaw.length > 4 && fracRaw[4] >= "5") frac += 1n;
  return sign * (whole * SCALE + frac);
}

export function fmt4(d: Dec): string {
  const neg = d < 0n;
  const a = neg ? -d : d;
  const whole = a / SCALE;
  const frac = (a % SCALE).toString().padStart(4, "0");
  return `${neg ? "-" : ""}${whole}.${frac}`;
}

function divRoundHalfUp(num: Dec, den: Dec): Dec {
  if (den === 0n) throw new Error("DIVISION_BY_ZERO");
  const neg = (num < 0n) !== (den < 0n);
  const n = num < 0n ? -num : num;
  const d = den < 0n ? -den : den;
  let q = n / d;
  const r = n % d;
  if (r * 2n >= d) q += 1n;
  return neg ? -q : q;
}

export function fmt2(d: Dec): string {
  const cents = divRoundHalfUp(d, 100n);
  const neg = cents < 0n;
  const a = neg ? -cents : cents;
  const whole = a / 100n;
  const frac = (a % 100n).toString().padStart(2, "0");
  return `${neg ? "-" : ""}${whole}.${frac}`;
}

export function toNum(d: Dec): number {
  return Number(d) / 10000;
}

export function add(a: Dec, b: Dec): Dec { return a + b; }
export function sub(a: Dec, b: Dec): Dec { return a - b; }
export function sumD(values: Dec[]): Dec { let t = 0n; for (const v of values) t += v; return t; }

/** Multiply two Dec values, rounding half-up. */
export function mul(a: Dec, b: Dec): Dec {
  return divRoundHalfUp(a * b, SCALE);
}

/** Multiply two Dec values, rounding away from zero (conservative ceiling). */
export function mulUp(a: Dec, b: Dec): Dec {
  const p = a * b;
  const neg = p < 0n;
  const ap = neg ? -p : p;
  const q = ap / SCALE + (ap % SCALE === 0n ? 0n : 1n);
  return neg ? -q : q;
}

/** Multiply two Dec values, truncating toward zero. */
export function mulDown(a: Dec, b: Dec): Dec {
  return (a * b) / SCALE;
}

/** Ceiling division for positive values (used for per-unit reservation splits). */
export function divCeil(a: Dec, b: Dec): Dec {
  if (b <= 0n) throw new Error("DIVISION_BY_ZERO");
  const q = a / b;
  const r = a % b;
  if (r === 0n) return q;
  return a > 0n ? q + 1n : q;
}

/** Round up to the next paisa (2 decimal places). */
export function ceil2(d: Dec): Dec {
  const step = 100n;
  const r = d % step;
  if (r === 0n) return d;
  return d > 0n ? d + (step - r) : d - r;
}

/** Round down to the paisa (2 decimal places). */
export function floor2(d: Dec): Dec {
  const step = 100n;
  const r = d % step;
  if (r === 0n) return d;
  return d > 0n ? d - r : d - (step + r);
}

/** Basis points of a value, rounded up to the paisa. */
export function bpsUp(a: Dec, bps: number): Dec {
  if (!Number.isFinite(bps) || bps < 0) throw new Error("INVALID_BPS");
  return ceil2(divCeil(a * dec(bps), 10000n * SCALE));
}

export function minD(a: Dec, b: Dec): Dec { return a < b ? a : b; }
export function maxD(a: Dec, b: Dec): Dec { return a > b ? a : b; }
export function absD(a: Dec): Dec { return a < 0n ? -a : a; }
export function negD(a: Dec): Dec { return -a; }
export function cmpD(a: Dec, b: Dec): number { return a < b ? -1 : a > b ? 1 : 0; }
export function isZero(a: Dec): boolean { return a === 0n; }
export function isPos(a: Dec): boolean { return a > 0n; }
export function isNeg(a: Dec): boolean { return a < 0n; }

/** Indian-grouped rupee display, e.g. ₹1,00,000.00 */
export function inr(d: Dec): string {
  const s = fmt2(d);
  const neg = s.startsWith("-");
  const [whole, frac] = (neg ? s.slice(1) : s).split(".");
  let grouped: string;
  if (whole.length <= 3) grouped = whole;
  else {
    const last3 = whole.slice(-3);
    const rest = whole.slice(0, -3);
    grouped = rest.replace(/\B(?=(\d{2})+(?!\d))/g, ",") + "," + last3;
  }
  return `₹${neg ? "-" : ""}${grouped}.${frac}`;
}
