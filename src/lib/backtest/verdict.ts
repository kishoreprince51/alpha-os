/**
 * Backtest performance classification (audit defect D-04 / BT-01).
 *
 * The previous implementation stored a single ambiguous verdict and labelled a
 * strategy "EDGE" whenever its out-of-sample return merely beat a *more
 * negative* benchmark. A strategy that loses 5.9% while the benchmark loses 32%
 * is NOT profitable — it is a relative outperformer with a negative absolute
 * return.
 *
 * This module separates the four independent questions the audit demanded:
 *   A. absolute profitability   (net of transaction costs)
 *   B. benchmark performance    (relative)
 *   C. risk-adjusted acceptability
 *   D. statistical evidence / OOS stability
 *
 * "EDGE" is never returned. A promotion decision (RESEARCH_CANDIDATE vs
 * REJECTED) requires a POSITIVE absolute return AND positive net expectancy AND
 * an adequate sample — beating a benchmark alone is never sufficient.
 *
 * Pure, dependency-free, deterministic: unit-testable without a database.
 */

/** Numeric thresholds — every acceptance criterion is explicit and documented. */
export const BACKTEST_CRITERIA = {
  /** |net return| at or below this (%) is treated as flat, not directional. */
  FLAT_BAND_PCT: 0.5,
  /** Margin (pp) beyond the benchmark before we call outperformance/under. */
  BENCHMARK_MARGIN_PCT: 1.0,
  /** Below this trade count a result is statistically meaningless. */
  MIN_TRADES_EVIDENCE: 5,
  /** Minimum trades before a strategy can even be considered a research candidate. */
  MIN_TRADES_RESEARCH: 20,
  /** Minimum profit factor for positive net expectancy (1.0 == break-even). */
  MIN_PROFIT_FACTOR: 1.2,
  /** Maximum out-of-sample drawdown (%) a research candidate may carry. */
  MAX_ACCEPTABLE_DRAWDOWN_PCT: 40,
  /** In-sample vs OOS divergence (pp) above which the result is unstable. */
  STABILITY_MAX_DELTA_PCT: 60,
} as const;

export type AbsoluteClass =
  | "POSITIVE_ABSOLUTE_RETURN"
  | "NEGATIVE_ABSOLUTE_RETURN"
  | "FLAT_ABSOLUTE_RETURN";

export type RelativeClass =
  | "OUTPERFORMED_BENCHMARK"
  | "UNDERPERFORMED_BENCHMARK"
  | "MATCHED_BENCHMARK";

export type ExpectancyClass =
  | "POSITIVE_NET_EXPECTANCY"
  | "NEGATIVE_NET_EXPECTANCY"
  | "INSUFFICIENT_EVIDENCE";

export type DecisionClass = "RESEARCH_CANDIDATE" | "REJECTED";

export interface BacktestMetricsInput {
  /** Out-of-sample net return after transaction costs (%). */
  testNetReturnPct: number | null | undefined;
  /** Buy-and-hold return over the same window (%). */
  benchmarkReturnPct: number | null | undefined;
  /** Number of completed out-of-sample trades. */
  nTrades: number | null | undefined;
  /** In-sample net return (%), for stability comparison. */
  trainNetReturnPct?: number | null;
  maxDrawdownPct?: number | null;
  sharpe?: number | null;
  profitFactor?: number | null;
  winRatePct?: number | null;
}

export interface BacktestVerdict {
  /** Short single code safe to persist in BacktestRun.verdict. */
  primary: DecisionClass | "INSUFFICIENT_EVIDENCE" | "UNSTABLE_OUT_OF_SAMPLE";
  absolute: AbsoluteClass;
  relative: RelativeClass;
  expectancy: ExpectancyClass;
  decision: DecisionClass;
  /** Every applicable classification code, most specific first. */
  codes: string[];
  /** Human-readable one-line summary for the UI / audit log. */
  summary: string;
  /** Each acceptance criterion that fired, with the number that triggered it. */
  reasons: string[];
}

const num = (v: number | null | undefined): number =>
  typeof v === "number" && Number.isFinite(v) ? v : 0;

/**
 * Classify a backtest result. Never returns "EDGE"; never promotes on relative
 * performance alone.
 */
export function classifyBacktest(m: BacktestMetricsInput): BacktestVerdict {
  const C = BACKTEST_CRITERIA;
  const net = num(m.testNetReturnPct);
  const bench = num(m.benchmarkReturnPct);
  const trades = Math.max(0, Math.floor(num(m.nTrades)));
  const reasons: string[] = [];

  // ── A. Absolute profitability ────────────────────────────────────────────
  let absolute: AbsoluteClass;
  if (net > C.FLAT_BAND_PCT) absolute = "POSITIVE_ABSOLUTE_RETURN";
  else if (net < -C.FLAT_BAND_PCT) absolute = "NEGATIVE_ABSOLUTE_RETURN";
  else absolute = "FLAT_ABSOLUTE_RETURN";
  reasons.push(`absolute: OOS net ${net.toFixed(2)}% (flat band ±${C.FLAT_BAND_PCT}%)`);

  // ── B. Benchmark performance (independent of A) ──────────────────────────
  const excess = net - bench;
  let relative: RelativeClass;
  if (excess > C.BENCHMARK_MARGIN_PCT) relative = "OUTPERFORMED_BENCHMARK";
  else if (excess < -C.BENCHMARK_MARGIN_PCT) relative = "UNDERPERFORMED_BENCHMARK";
  else relative = "MATCHED_BENCHMARK";
  reasons.push(
    `relative: ${excess >= 0 ? "+" : ""}${excess.toFixed(2)}pp vs benchmark ` +
      `${bench.toFixed(2)}% (margin ±${C.BENCHMARK_MARGIN_PCT}pp)`,
  );

  // ── C. Net expectancy ────────────────────────────────────────────────────
  const pf = typeof m.profitFactor === "number" && Number.isFinite(m.profitFactor) ? m.profitFactor : null;
  let expectancy: ExpectancyClass;
  if (trades < C.MIN_TRADES_EVIDENCE) {
    expectancy = "INSUFFICIENT_EVIDENCE";
    reasons.push(`expectancy: ${trades} trades < ${C.MIN_TRADES_EVIDENCE} minimum`);
  } else if (net > 0 && (pf === null || pf >= C.MIN_PROFIT_FACTOR)) {
    expectancy = "POSITIVE_NET_EXPECTANCY";
    reasons.push(`expectancy: positive with profit factor ${pf === null ? "n/a" : pf}`);
  } else {
    expectancy = "NEGATIVE_NET_EXPECTANCY";
    reasons.push(
      `expectancy: ${net <= 0 ? `net ${net.toFixed(2)}% ≤ 0` : `profit factor ${pf} < ${C.MIN_PROFIT_FACTOR}`}`,
    );
  }

  // ── D. Statistical evidence / OOS stability ──────────────────────────────
  let insufficient = trades < C.MIN_TRADES_RESEARCH;
  let unstable = false;
  if (typeof m.trainNetReturnPct === "number" && Number.isFinite(m.trainNetReturnPct)) {
    const delta = Math.abs(m.trainNetReturnPct - net);
    if (delta > C.STABILITY_MAX_DELTA_PCT) {
      unstable = true;
      reasons.push(
        `stability: |IS ${m.trainNetReturnPct.toFixed(2)}% − OOS ${net.toFixed(2)}%| = ` +
          `${delta.toFixed(2)}pp > ${C.STABILITY_MAX_DELTA_PCT}pp`,
      );
    }
  }
  if (insufficient) {
    reasons.push(`evidence: ${trades} trades < ${C.MIN_TRADES_RESEARCH} research minimum`);
  }

  // ── Decision: nobody is promoted for beating a benchmark alone ────────────
  const dd = typeof m.maxDrawdownPct === "number" && Number.isFinite(m.maxDrawdownPct)
    ? Math.abs(m.maxDrawdownPct)
    : 0;
  const drawdownOk = dd <= C.MAX_ACCEPTABLE_DRAWDOWN_PCT;
  if (!drawdownOk) reasons.push(`risk: drawdown ${dd.toFixed(1)}% > ${C.MAX_ACCEPTABLE_DRAWDOWN_PCT}%`);

  const promotable =
    absolute === "POSITIVE_ABSOLUTE_RETURN" &&
    expectancy === "POSITIVE_NET_EXPECTANCY" &&
    !insufficient &&
    !unstable &&
    drawdownOk;

  const decision: DecisionClass = promotable ? "RESEARCH_CANDIDATE" : "REJECTED";

  const codes: string[] = [absolute, relative, expectancy];
  if (unstable) codes.push("UNSTABLE_OUT_OF_SAMPLE");
  if (insufficient) codes.push("INSUFFICIENT_EVIDENCE");
  codes.push(decision);

  let primary: BacktestVerdict["primary"];
  if (unstable) primary = "UNSTABLE_OUT_OF_SAMPLE";
  else if (insufficient) primary = "INSUFFICIENT_EVIDENCE";
  else primary = decision;

  return {
    primary,
    absolute,
    relative,
    expectancy,
    decision,
    codes,
    summary: `${absolute} · ${relative} · ${expectancy} → ${decision}`,
    reasons,
  };
}
