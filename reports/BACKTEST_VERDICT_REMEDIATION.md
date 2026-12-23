# BACKTEST VERDICT REMEDIATION (defect BT-01 / D-04)

## The defect (reproduced in source)

`src/app/api/backtest/route.ts` computed a single verdict:

```ts
const verdict = result.test.n_trades >= 5 && testRet > bh + 1 ? "EDGE"
  : result.test.n_trades < 5 ? "OWNER_REVIEW" : "NO_EDGE";
```

A strategy that returned **−5.87 %** was labelled `EDGE` because the benchmark
returned −32.03 %. It merely *lost less*. The audit's complaint was correct:
the label conflated "beat the benchmark" with "made money".

## The fix

New pure module `src/lib/backtest/verdict.ts` with an explicit, documented
criteria object (`BACKTEST_CRITERIA`) and four independent axes:

| Axis | Values |
|---|---|
| Absolute | `POSITIVE_ABSOLUTE_RETURN` · `NEGATIVE_ABSOLUTE_RETURN` · `FLAT_ABSOLUTE_RETURN` |
| Relative | `OUTPERFORMED_BENCHMARK` · `UNDERPERFORMED_BENCHMARK` · `MATCHED_BENCHMARK` |
| Expectancy | `POSITIVE_NET_EXPECTANCY` · `NEGATIVE_NET_EXPECTANCY` · `INSUFFICIENT_EVIDENCE` |
| Evidence / decision | `RESEARCH_CANDIDATE` · `REJECTED` · `INSUFFICIENT_EVIDENCE` · `UNSTABLE_OUT_OF_SAMPLE` |

Acceptance criteria (explicit constants, not magic numbers):

- flat band ±0.5 % — a return inside it is not directional;
- benchmark margin ±1.0 pp — the threshold for "beat/lag";
- ≥ 5 trades before expectancy is measurable; ≥ 20 before promotion is possible;
- profit factor ≥ 1.2 for positive expectancy;
- drawdown ≤ 40 % to be promotable;
- in-sample vs out-of-sample divergence ≤ 60 pp, else `UNSTABLE_OUT_OF_SAMPLE`.

Promotion to `RESEARCH_CANDIDATE` requires **all** of: positive absolute return,
positive net expectancy, ≥ 20 trades, stable OOS, and drawdown ≤ 40 %. Beating a
negative benchmark can never promote a strategy. `"EDGE"` is never produced.

The API now stores `verdict = classification.primary`, carries the full
classification in the audit log, and returns `classification` in the response.
The human-readable summary is appended to `BacktestRun.note`
(e.g. `NEGATIVE_ABSOLUTE_RETURN · OUTPERFORMED_BENCHMARK · NEGATIVE_NET_EXPECTANCY → REJECTED`).

## Golden tests

`scripts/test_backtest_verdict.ts` (run: `bun scripts/test_backtest_verdict.ts`).

| # | Scenario | Asserted outcome |
|---|---|---|
| 1 | +18 % OOS, beats +5 % benchmark | POSITIVE · OUTPERFORMED · RESEARCH_CANDIDATE |
| 2 | **−5.87 % OOS, beats −32 % benchmark (the shipped bug)** | NEGATIVE · OUTPERFORMED · **REJECTED**, never EDGE |
| 3 | +10 % OOS, but benchmark +25 % | POSITIVE · UNDERPERFORMED · RESEARCH_CANDIDATE |
| 4 | −12 % OOS, benchmark −2 % | NEGATIVE · UNDERPERFORMED · REJECTED |
| 5 | gross-positive flipped negative by costs (−1.4 %) | NEGATIVE · REJECTED |
| 6 | 8 trades (below research floor) | INSUFFICIENT_EVIDENCE · REJECTED |
| 7 | IS +120 %, OOS −8 % | UNSTABLE_OUT_OF_SAMPLE · REJECTED |
| 8 | +40 % but 65 % drawdown | REJECTED (drawdown gate) |

**Result: 32 passed, 0 failed.**

## What this does not claim

The classification is a *reporting* fix. It does not make any strategy
profitable, and the seeded backtests remain MOCK-data results. Backtest ≠
profitability.
