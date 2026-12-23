# PHASE 3 ROLLBACK PLAN

Date: 2026-12-21. Scope: disable or remove Phase 3 validation code without touching capital, risk, OMS, paper, broker or existing pipeline records. The repo is not a git repository; rollback is file-based.

## 1. What Phase 3 added

| Area | Path |
|---|---|
| Validation kernel | `engine/alpha/strategy_validation/` (`__init__.py`, `constants.py`, `core.py`, `robustness_ml.py`, `ml_validation.py`, `qualification.py`, `indicators_audit.py`, `pipeline.py`) |
| Engine command wiring | `engine/cli.py` (`strategy_validation`, `strategy_validation.indicators`, repo-root sys.path) |
| TS library | `src/lib/validation/{types,request-validator,revalidation,runner,service}.ts` |
| API | `src/app/api/validation/strategy/route.ts` |
| UI | `src/components/validation/strategy-validation-dashboard.tsx`; import + mount in `src/components/pipeline/pipeline-center.tsx` |
| Fixture/generator | `experiments/validation/fixtures/test_only_regime_daily.{csv,meta.json}`, `scripts/gen_phase3_fixture.py` |
| Tests | `engine/tests/test_strategy_validation.py`, `scripts/test_strategy_validation.ts` |
| Docs | 12 Phase 3 reports + `IMPLEMENTATION_STATUS.md` update + `INDICATOR_VALIDATION_REPORT.md` update |
| Small Phase 2B fix | `src/app/api/simulation/nautilus/route.ts` helper exports made module-private (typecheck) |

## 2. Rollback levels

### Level 0 — Disable UI entry (safest, no code deletion)
Remove the `<StrategyValidationDashboard />` line and import from `pipeline-center.tsx`. This hides the dashboard; the API and kernel remain dormant. No data changes.

### Level 1 — Disable API execution
Move or rename `src/app/api/validation/strategy/route.ts` (e.g. `.disabled`). Unauthenticated and owner calls then return 404. UI buttons fail safely. Engine and TS library stay in place for tests.

### Level 2 — Remove validation kernel command
Remove `strategy_validation` and `strategy_validation.indicators` from `engine/cli.py` `COMMANDS` and remove the two command functions/imports. The Python package can stay on disk, unused.

### Level 3 — Full code removal
Delete the Phase 3 paths listed in §1, revert `pipeline-center.tsx`, revert `cli.py`, and restore the 12 docs/status entries if required. Phase 2B helper export change can be kept (it is a safe typecheck fix) or restored.

## 3. Data handling

- Existing `PipelineRun`/`PipelineStage`/`EvidenceRecord`/`ResearchExperiment` rows created by Phase 3 are append-only evidence. Do **not** delete them as part of a code rollback; they are the audit record of what was tested. If the owner wants them hidden, mark evidence `STALE` through a reviewed data-retention procedure — never silently mutate history.
- No strategy registry, capital, paper, risk, OMS or broker rows were changed by Phase 3. No cleanup is needed there.
- `AuditLog` entries remain.

## 4. Verification after rollback

1. `bunx tsc --noEmit` (should still pass).
2. `bun run build`.
3. `bun scripts/test_backtest_verdict.ts` (32 passed).
4. `experiments/alpha_engine_venv/Scripts/python.exe -m pytest engine/tests -q` — remove or deselect `test_strategy_validation.py` if the kernel is removed; all pre-existing tests must stay green.
5. Confirm no route at `/api/validation/strategy` if Level 1+ was applied.
6. Confirm live trading remains disabled and central capital/risk/OMS paths are unchanged.

## 5. Safety notes

- Do not use rollback to promote a strategy or to bypass a failed gate.
- Do not delete evidence to make a validation report look better.
- Do not modify `.env`, credentials or `prisma/schema.prisma` for rollback.
- Rollback does not authorise live trading.
