# PHASE 3 BASELINE AUDIT — Strategy Validation, Regimes, ML and Paper Qualification

Date: 2026-12-21. Environment: Windows host, Git Bash, isolated engine venv `experiments/alpha_engine_venv` (Python 3.11). **Live trading: prohibited and not enabled.**

## 1. What already existed (reused, not rebuilt)

| Capability | Existing implementation | Phase 3 use |
|---|---|---|
| Deterministic backtest kernel | `engine/alpha/backtest.py` (`run`, `_simulate`, `SIGNAL_FN`, `STRATEGIES`) | stages 3–8 (execution, costs, folds, full-period trades) |
| Indian statutory charges | `engine/alpha/paper.py:charges` (brokerage, STT, exchange, SEBI, IPFT, GST, stamp duty, schedule effective date) | stage 6 |
| Slippage/fill model | `engine/alpha/paper.py:simulate_fill` | stages 5, 6, 12 execution evidence |
| Robustness statistics | `engine/alpha/robustness.py` (`monte_carlo_reshuffle`, `bootstrap`, `parameter_sensitivity`) | stage 7 |
| Walk-forward/purged split | `engine/alpha/quant.py:walk_forward`; `alpha_strategy_intelligence/validation.py:purged_walk_forward` | stages 4, 8, 11 |
| Regime detection | `alpha_strategy_intelligence/regime.py` (`detect`, `strategy_regime_performance`) | stage 9 |
| ML baselines/models/calibration | `engine/alpha/quant.py` (majority baseline, LOGREG/RF/GBM, ECE, confusion matrix) | stage 11 |
| Model registry and drift helpers | `alpha_strategy_intelligence/registry.py`, `engine/alpha/model_registry.py` | stage 11 metadata; no promotion |
| Prisma records | `PipelineRun`, `PipelineStage`, `EvidenceRecord`, `ResearchExperiment`, `StrategyRegistry`, `AuditLog` | persistence; **no schema change** |
| Auth/audit/API | `ownerGuard`, `audit`, `ok/fail/handleError` | owner-only API, audit trail |
| Paper trading | `PaperAccount/Order/Position/Trade`, `src/lib/paper*.ts`, central Risk Manager, capital ledger/OMS | stage 12 evidence only, unchanged authority |
| NautilusTrader simulation | Phase 2B adapter, comparison artifact, `src/lib/simulation/*` | stage 10 evidence source (simulation-only) |
| Pipeline Center UI | `src/components/pipeline/pipeline-center.tsx`, Nautilus panel | new dashboard mounted inside it |

No duplicate engine, database, agent, ledger, OMS or Risk Manager was created.

## 2. Gaps found before this phase

1. The old 13-stage mapping (`STRATEGY_VALIDATION_13_STAGE_MAPPING.md`) was a document, not executable code; no stage had machine-enforced pass/fail criteria.
2. No blocking semantics: later stages could be described while earlier evidence was missing.
3. No enforced data classification gate for paper qualification (TEST_ONLY could be confused with genuine evidence).
4. No systematic regime cell sample discipline in a validation record.
5. No ML validation that reports leakage checks, calibration, reproducibility, registry versions and non-self-approval in one auditable object.
6. No paper qualification plan (pre-registered minimum observation days/trades), stale-feed, reject-reason, risk-approval and expected-vs-simulated execution checks.
7. No revalidation invalidation: old approvals could be reused after a material change.
8. No dashboard showing all 13 stage statuses, evidence, regimes, comparison, ML, paper status, rejection reasons and audit trail together.

## 3. Constraints respected

- Existing paper capital and central Risk Manager remain authoritative. Validation never changes them.
- `StrategyRegistry.eligibilityStatus` is never written by validation.
- Live order placement, broker credentials and live activation paths do not exist in the Phase 3 code.
- TEST_ONLY synthetic data can exercise the engine but never grants paper eligibility.
- No schema migration, no new database file, no new process authority.
- Independent review by a separate human/agent is **not available in this environment**; this is recorded as a condition, not simulated.

## 4. Baseline conclusion

The project already had the deterministic parts (backtest, costs, statistics, regimes, ML, paper, Nautilus simulation). Phase 3 adds the missing **orchestration, mandatory blocking, evidence persistence, revalidation and owner-facing dashboard**. Baseline status: READY FOR PHASE 3 IMPLEMENTATION.
