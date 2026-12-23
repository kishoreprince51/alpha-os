/**
 * Golden tests for src/lib/backtest/verdict.ts (audit defect BT-01).
 *
 * Run: bun scripts/test_backtest_verdict.ts
 *
 * Proves the classification separates absolute / relative / expectancy /
 * evidence, that "EDGE" is never produced, and that a strategy which merely
 * beats a more-negative benchmark is REJECTED rather than promoted.
 */
import { classifyBacktest } from "../src/lib/backtest/verdict";

let pass = 0;
let fail = 0;
const failures: string[] = [];

function check(name: string, cond: boolean, detail = "") {
  if (cond) {
    pass++;
    console.log(`  PASS ${name}`);
  } else {
    fail++;
    failures.push(`${name}${detail ? ` :: ${detail}` : ""}`);
    console.log(`  FAIL ${name} ${detail}`);
  }
}

function neverEdge(v: ReturnType<typeof classifyBacktest>) {
  const flat = [v.primary, v.absolute, v.relative, v.expectancy, v.decision, ...v.codes].join("|");
  return !/\bEDGE\b/.test(flat);
}

console.log("── 1. profitable absolute return + benchmark outperformance");
{
  const v = classifyBacktest({
    testNetReturnPct: 18,
    benchmarkReturnPct: 5,
    nTrades: 40,
    trainNetReturnPct: 20,
    maxDrawdownPct: 20,
    profitFactor: 1.8,
    winRatePct: 58,
  });
  check("absolute POSITIVE", v.absolute === "POSITIVE_ABSOLUTE_RETURN");
  check("relative OUTPERFORMED", v.relative === "OUTPERFORMED_BENCHMARK");
  check("expectancy POSITIVE", v.expectancy === "POSITIVE_NET_EXPECTANCY");
  check("decision RESEARCH_CANDIDATE", v.decision === "RESEARCH_CANDIDATE", v.summary);
  check("primary RESEARCH_CANDIDATE", v.primary === "RESEARCH_CANDIDATE");
  check("never EDGE", neverEdge(v));
}

console.log("── 2. NEGATIVE absolute return but benchmark outperformance (the shipped bug)");
{
  const v = classifyBacktest({
    testNetReturnPct: -5.87,
    benchmarkReturnPct: -32.03,
    nTrades: 14,
    trainNetReturnPct: -3,
    maxDrawdownPct: 18,
    profitFactor: 0.8,
    winRatePct: 42,
  });
  check("absolute NEGATIVE", v.absolute === "NEGATIVE_ABSOLUTE_RETURN");
  check("relative OUTPERFORMED (still true)", v.relative === "OUTPERFORMED_BENCHMARK");
  check("expectancy NEGATIVE", v.expectancy === "NEGATIVE_NET_EXPECTANCY");
  check("decision REJECTED", v.decision === "REJECTED", v.summary);
  check("NOT promoted for beating the benchmark", v.primary !== "RESEARCH_CANDIDATE");
  check("never EDGE", neverEdge(v));
}

console.log("── 3. profitable return but benchmark underperformance");
{
  const v = classifyBacktest({
    testNetReturnPct: 10,
    benchmarkReturnPct: 25,
    nTrades: 35,
    trainNetReturnPct: 12,
    maxDrawdownPct: 15,
    profitFactor: 1.5,
  });
  check("absolute POSITIVE", v.absolute === "POSITIVE_ABSOLUTE_RETURN");
  check("relative UNDERPERFORMED", v.relative === "UNDERPERFORMED_BENCHMARK");
  check("decision RESEARCH_CANDIDATE (absolute still positive)", v.decision === "RESEARCH_CANDIDATE");
  check("summary states underperformance", /UNDERPERFORMED_BENCHMARK/.test(v.summary));
}

console.log("── 4. negative return and benchmark underperformance");
{
  const v = classifyBacktest({
    testNetReturnPct: -12,
    benchmarkReturnPct: -2,
    nTrades: 30,
    trainNetReturnPct: -10,
    maxDrawdownPct: 30,
    profitFactor: 0.6,
  });
  check("absolute NEGATIVE", v.absolute === "NEGATIVE_ABSOLUTE_RETURN");
  check("relative UNDERPERFORMED", v.relative === "UNDERPERFORMED_BENCHMARK");
  check("decision REJECTED", v.decision === "REJECTED");
}

console.log("── 5. positive gross but negative net (costs erode the edge)");
{
  // The engine reports NET return after charges; a gross-positive strategy that
  // is net-negative reaches the classifier as a negative net return and must
  // never be described as profitable.
  const v = classifyBacktest({
    testNetReturnPct: -1.4, // gross was positive; charges flipped it
    benchmarkReturnPct: -3,
    nTrades: 60,
    trainNetReturnPct: -1,
    maxDrawdownPct: 9,
    profitFactor: 0.95,
  });
  check("absolute NEGATIVE after costs", v.absolute === "NEGATIVE_ABSOLUTE_RETURN");
  check("expectancy NEGATIVE", v.expectancy === "NEGATIVE_NET_EXPECTANCY");
  check("decision REJECTED", v.decision === "REJECTED");
  check("never EDGE", neverEdge(v));
}

console.log("── 6. insufficient sample size");
{
  const v = classifyBacktest({
    testNetReturnPct: 30,
    benchmarkReturnPct: 2,
    nTrades: 8,
    trainNetReturnPct: 28,
    maxDrawdownPct: 10,
    profitFactor: 2.4,
  });
  // 8 trades clears the 5-trade *evidence* floor but not the 20-trade *research*
  // floor: expectancy can be measured yet the sample cannot support promotion.
  check("expectancy measurable (>= evidence floor)", v.expectancy === "POSITIVE_NET_EXPECTANCY");
  check("primary INSUFFICIENT_EVIDENCE", v.primary === "INSUFFICIENT_EVIDENCE", v.summary);
  check("codes include INSUFFICIENT_EVIDENCE", v.codes.includes("INSUFFICIENT_EVIDENCE"));
  check("decision REJECTED", v.decision === "REJECTED");
}

console.log("── 7. strong in-sample, poor out-of-sample");
{
  const v = classifyBacktest({
    testNetReturnPct: -8,
    benchmarkReturnPct: 1,
    nTrades: 45,
    trainNetReturnPct: 120,
    maxDrawdownPct: 22,
    profitFactor: 0.7,
  });
  check("primary UNSTABLE_OUT_OF_SAMPLE", v.primary === "UNSTABLE_OUT_OF_SAMPLE", v.summary);
  check("codes include UNSTABLE_OUT_OF_SAMPLE", v.codes.includes("UNSTABLE_OUT_OF_SAMPLE"));
  check("decision REJECTED", v.decision === "REJECTED");
}

console.log("── 8. excessive drawdown blocks promotion even when profitable");
{
  const v = classifyBacktest({
    testNetReturnPct: 40,
    benchmarkReturnPct: 5,
    nTrades: 50,
    trainNetReturnPct: 42,
    maxDrawdownPct: 65,
    profitFactor: 2.0,
  });
  check("absolute POSITIVE", v.absolute === "POSITIVE_ABSOLUTE_RETURN");
  check("decision REJECTED on drawdown", v.decision === "REJECTED", v.summary);
}

console.log("");
console.log(`RESULT: ${pass} passed, ${fail} failed`);
if (failures.length) {
  console.log("Failed checks:");
  for (const f of failures) console.log(`  - ${f}`);
  process.exit(1);
}
process.exit(0);
