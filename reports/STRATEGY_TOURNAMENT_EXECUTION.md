# STRATEGY TOURNAMENT EXECUTION (defect M-03 / S-10)

## Baseline defect

The tournament was a `PENDING` scaffold; no candidate was ever registered,
backtested or ranked.

## What was built

`scripts/strategy_tournament.py` — runs genuinely different strategies over the
**same** bars and cost model (`spread_bps 6`, date-aware charges, 70/30 split,
3 folds), ranks them on explicit criteria and records rejections.

Criteria (`CRITERIA`): ≥ 20 OOS trades, net return > 0, drawdown ≤ 40 %,
profit factor ≥ 1.0. Ranking score `net − 0.5 × drawdown` is applied **only**
among accepted candidates, so the winner is never chosen on raw return.

## Executed result

```
== STRATEGY TOURNAMENT ==
  dataset: SYNTHETIC 4000 bars (seed 20261206)
  sma_cross_v1       REJECT net    -0.14%  dd   8.4%  trades   3
    └ 3 trades < 20; net -0.14% <= 0.0%; profit factor 0.861 < 1.0
  rsi_reversion_v1   ACCEPT net     3.59%  dd   9.8%  trades  75  score -1.299
  supertrend_v1      REJECT net     5.30%  dd  20.7%  trades   1
    └ 1 trades < 20
  breakout20_v1      REJECT net    -4.53%  dd  11.8%  trades  42
    └ net -4.53% <= 0.0%; profit factor 0.723 < 1.0
  sma_noise_v0       REJECT net     0.82%  dd   9.8%  trades   6
    └ 6 trades < 20
  winner: rsi_reversion_v1 → PROMOTED_TO_RESEARCH_CANDIDATE
  can-reject proof (sma_noise_v0 rejected): True
```

Evidence JSON: `reports/evidence/strategy_tournament.json`.

## What this proves

- The tournament **executes** real backtests (not scaffolds).
- It **discriminates**: 1 accepted, 4 rejected on explicit criteria.
- It **rejects a deliberately poor candidate** (`sma_noise_v0`, a 2/3 SMA
  whipsaw) — proving rejection is real, not theoretical.
- The winner is a *research candidate only*. It is not approved for trading and
  does not auto-modify active strategy or risk policy.

## Honest limitations

- Data is **SYNTHETIC** (deterministic). It proves the execution path and the
  rejection logic; it does **not** demonstrate market alpha.
- `supertrend_v1` shows a positive net return but only 1 trade — correctly
  rejected for insufficient evidence rather than being promoted for its return.
- Candidate registration is file-based in this script; the persisted
  `StrategyTournament` model/UI remains un-wired to this script (NOT_TESTED for
  the UI path).
