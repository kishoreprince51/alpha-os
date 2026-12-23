/**
 * DATA VALIDATION AGENT — configurable rule engine.
 *
 * Critical failures quarantine the record: unverified data NEVER enters the
 * trusted market-data stream. Warnings are recorded but do not block.
 * Thresholds are configurable via env (MD_*); defaults are deliberately
 * conservative for NSE/BSE equities and indices.
 */
import type { CanonicalBar, CanonicalQuote, CanonicalOptionContract, RuleResult, ValidationResult } from "./types";

export interface ValidationConfig {
  /** max abs day-over-day close jump before a WARNING flag (investigation) */
  jumpPct: number;
  /** sanity price bounds (₹) */
  priceMin: number;
  priceMax: number;
  /** max abs volume before a WARNING flag */
  volumeMax: number;
  /** how far in the future an exchange timestamp may be (clock skew, s) */
  futureToleranceS: number;
}

export const DEFAULT_VALIDATION_CONFIG: ValidationConfig = {
  jumpPct: num(process.env.MD_JUMP_PCT, 25),
  priceMin: num(process.env.MD_PRICE_MIN, 0.05),
  priceMax: num(process.env.MD_PRICE_MAX, 1_000_000),
  volumeMax: num(process.env.MD_VOLUME_MAX, 5_000_000_000),
  futureToleranceS: num(process.env.MD_FUTURE_TOL_S, 120),
};

function num(v: string | undefined, d: number): number {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : d;
}

function verdict(rules: RuleResult[]): ValidationResult {
  const failedCritical = rules.filter((r) => !r.passed && r.severity === "CRITICAL").map((r) => r.rule);
  const failedWarnings = rules.filter((r) => !r.passed && r.severity === "WARNING").map((r) => r.rule);
  return {
    status: failedCritical.length ? "QUARANTINED" : "VALID",
    rules,
    failedCritical,
    failedWarnings,
  };
}

function checkPrice(name: string, v: number | null | undefined, cfg: ValidationConfig, rules: RuleResult[]) {
  if (v == null) return; // missing fields handled separately (WARNING)
  rules.push({
    rule: "PRICE_OUT_OF_RANGE",
    severity: "CRITICAL",
    passed: v > 0 && v <= cfg.priceMax && v >= cfg.priceMin / 10,
    message: v <= 0 ? `${name} ${v} is not positive` : v > cfg.priceMax ? `${name} ${v} exceeds sanity bound` : `${name} ${v} below sanity bound`,
  });
}

/** Timestamp validity. A missing timestamp is only critical where the record
 * is meaningless without it (candles); for quotes the absence is reported as
 * a WARNING (MISSING_EXCHANGE_TS) and freshness degrades honestly instead. */
function checkTimestamp(ts: Date | null | undefined, cfg: ValidationConfig, rules: RuleResult[], required: boolean) {
  if (ts == null) {
    if (required) {
      rules.push({ rule: "BAD_TIMESTAMP", severity: "CRITICAL", passed: false, message: "timestamp missing and required for this record type" });
    }
    return;
  }
  rules.push({
    rule: "BAD_TIMESTAMP",
    severity: "CRITICAL",
    passed: !isNaN(ts.getTime()) && ts.getTime() < Date.now() + cfg.futureToleranceS * 1000,
    message: isNaN(ts.getTime()) ? "exchange timestamp unparseable" : "exchange timestamp in the future beyond clock-skew tolerance",
  });
}

/** Validate a QUOTE record. */
export function validateQuote(q: CanonicalQuote, cfg = DEFAULT_VALIDATION_CONFIG): ValidationResult {
  const rules: RuleResult[] = [];

  // OHLC relationships (only on supplied fields)
  const { high, low, open, close, ltp } = q;
  if (high != null && low != null) {
    rules.push({ rule: "HIGH_LOW_VIOLATION", severity: "CRITICAL", passed: high >= low, message: `high ${high} < low ${low}` });
  }
  if (high != null && open != null) {
    rules.push({ rule: "HIGH_OPEN_VIOLATION", severity: "CRITICAL", passed: high >= open, message: `high ${high} < open ${open}` });
  }
  if (high != null && close != null) {
    rules.push({ rule: "HIGH_CLOSE_VIOLATION", severity: "CRITICAL", passed: high >= close, message: `high ${high} < close ${close}` });
  }
  if (low != null && open != null) {
    rules.push({ rule: "LOW_OPEN_VIOLATION", severity: "CRITICAL", passed: low <= open, message: `low ${low} > open ${open}` });
  }
  if (low != null && close != null) {
    rules.push({ rule: "LOW_CLOSE_VIOLATION", severity: "CRITICAL", passed: low <= close, message: `low ${low} > close ${close}` });
  }

  // Volume non-negative
  if (q.volume != null) {
    rules.push({ rule: "NEGATIVE_VOLUME", severity: "CRITICAL", passed: q.volume >= 0, message: `volume ${q.volume} negative` });
    rules.push({
      rule: "VOLUME_IMPLAUSIBLE",
      severity: "WARNING",
      passed: q.volume <= cfg.volumeMax,
      message: `volume ${q.volume} exceeds plausibility bound ${cfg.volumeMax}`,
    });
  }

  // Prices positive + in range
  checkPrice("ltp", ltp, cfg, rules);
  checkPrice("open", open, cfg, rules);
  checkPrice("high", high, cfg, rules);
  checkPrice("low", low, cfg, rules);
  checkPrice("close", close, cfg, rules);

  // Exchange timestamp validity
  checkTimestamp(q.exchangeTs, cfg, rules, false); // quotes: missing ts is a WARNING

  // Missing key fields → WARNING (a quote without any price is critical though)
  const anyPrice = [ltp, open, high, low, close].some((v) => v != null);
  rules.push({
    rule: "NO_PRICE",
    severity: "CRITICAL",
    passed: anyPrice,
    message: anyPrice ? "" : "no price field present at all",
  });
  if (!q.exchangeTs) {
    rules.push({ rule: "MISSING_EXCHANGE_TS", severity: "WARNING", passed: false, message: "quote lacks an exchange timestamp — freshness will be UNAVAILABLE/INDICATIVE" });
  }
  if (q.prevClose != null && close != null) {
    const jump = Math.abs((close - q.prevClose) / q.prevClose) * 100;
    if (isFinite(jump)) {
      rules.push({ rule: "UNEXPECTED_JUMP", severity: "WARNING", passed: jump <= cfg.jumpPct, message: `close moved ${jump.toFixed(2)}% vs prev close (threshold ${cfg.jumpPct}%) — flagged for investigation` });
    }
  }

  return verdict(rules);
}

/** Validate a CANDLE record. */
export function validateBar(b: CanonicalBar, cfg = DEFAULT_VALIDATION_CONFIG, prevClose?: number | null): ValidationResult {
  const rules: RuleResult[] = [];
  rules.push({ rule: "HIGH_LOW_VIOLATION", severity: "CRITICAL", passed: b.high >= b.low, message: `high ${b.high} < low ${b.low}` });
  rules.push({ rule: "HIGH_OPEN_VIOLATION", severity: "CRITICAL", passed: b.high >= b.open, message: `high ${b.high} < open ${b.open}` });
  rules.push({ rule: "HIGH_CLOSE_VIOLATION", severity: "CRITICAL", passed: b.high >= b.close, message: `high ${b.high} < close ${b.close}` });
  rules.push({ rule: "LOW_OPEN_VIOLATION", severity: "CRITICAL", passed: b.low <= b.open, message: `low ${b.low} > open ${b.open}` });
  rules.push({ rule: "LOW_CLOSE_VIOLATION", severity: "CRITICAL", passed: b.low <= b.close, message: `low ${b.low} > close ${b.close}` });
  rules.push({ rule: "NEGATIVE_VOLUME", severity: "CRITICAL", passed: b.volume >= 0, message: `volume ${b.volume} negative` });
  for (const [name, v] of [["open", b.open], ["high", b.high], ["low", b.low], ["close", b.close]] as const) {
    checkPrice(name, v, cfg, rules);
  }
  checkTimestamp(b.ts, cfg, rules, true); // candles are meaningless without a timestamp
  if (prevClose != null && prevClose > 0) {
    const jump = Math.abs((b.close - prevClose) / prevClose) * 100;
    rules.push({ rule: "UNEXPECTED_JUMP", severity: "WARNING", passed: isFinite(jump) && jump <= cfg.jumpPct, message: `close moved ${isFinite(jump) ? jump.toFixed(2) : "?"}% vs previous close (threshold ${cfg.jumpPct}%)` });
  }
  return verdict(rules);
}

/** Validate an option-contract record. */
export function validateOptionContract(c: CanonicalOptionContract, cfg = DEFAULT_VALIDATION_CONFIG): ValidationResult {
  const rules: RuleResult[] = [];
  rules.push({ rule: "BAD_EXPIRY", severity: "CRITICAL", passed: !isNaN(c.expiry.getTime()), message: "expiry unparseable" });
  if (c.instrumentType !== "FUT") {
    rules.push({ rule: "MISSING_STRIKE", severity: "CRITICAL", passed: c.strike != null && c.strike > 0, message: `option contract without valid strike (${c.strike})` });
  }
  if (c.openInterest != null) {
    rules.push({ rule: "NEGATIVE_OI", severity: "CRITICAL", passed: c.openInterest >= 0, message: `open interest ${c.openInterest} negative` });
  }
  if (c.volume != null) {
    rules.push({ rule: "NEGATIVE_VOLUME", severity: "CRITICAL", passed: c.volume >= 0, message: `volume ${c.volume} negative` });
  }
  if (c.impliedVol != null) {
    rules.push({ rule: "IV_OUT_OF_RANGE", severity: "WARNING", passed: c.impliedVol > 0 && c.impliedVol <= 500, message: `IV ${c.impliedVol}% outside plausible band` });
  }
  if (c.ltp != null) checkPrice("ltp", c.ltp, cfg, rules);
  checkTimestamp(c.exchangeTs ?? null, cfg, rules, false);
  return verdict(rules);
}

/** Cross-source conflict check between two observations of the same instrument. */
export function detectConflict(
  a: { ltp?: number | null; close?: number | null },
  b: { ltp?: number | null; close?: number | null },
  tolerancePct = num(process.env.MD_CONFLICT_PCT, 0.75),
): { conflicted: boolean; spreadPct: number | null } {
  const pa = a.ltp ?? a.close ?? null;
  const pb = b.ltp ?? b.close ?? null;
  if (pa == null || pb == null || pa <= 0 || pb <= 0) return { conflicted: false, spreadPct: null };
  const spreadPct = Math.abs(pa - pb) / Math.min(pa, pb) * 100;
  return { conflicted: spreadPct > tolerancePct, spreadPct: Math.round(spreadPct * 100) / 100 };
}

/** Missing-trading-session detection for bar series (calendar-aware: skip
 * weekends; holiday list is checked by the caller). */
export function findMissingSessions(dates: string[]): string[] {
  const have = new Set(dates);
  const missing: string[] = [];
  const sorted = [...dates].sort();
  if (!sorted.length) return missing;
  const start = new Date(sorted[0] + "T00:00:00Z");
  const end = new Date(sorted[sorted.length - 1] + "T00:00:00Z");
  for (let d = new Date(start); d <= end; d.setUTCDate(d.getUTCDate() + 1)) {
    const day = d.toISOString().slice(0, 10);
    const wd = d.getUTCDay();
    if (wd === 0 || wd === 6) continue; // weekends are not missing sessions
    if (!have.has(day)) missing.push(day);
  }
  return missing;
}
