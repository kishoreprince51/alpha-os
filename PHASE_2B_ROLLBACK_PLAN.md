# PHASE_2B_ROLLBACK_PLAN.md

**SIMULATION — NOT LIVE TRADING.** Rollback removes only Phase 2B additions. No database migration, schema change or trading-data change exists to undo.

## 1. Preconditions

- Stop any running simulation (POST `cancel` or `wsl.exe -d Ubuntu -- pkill -f service.py`).
- Confirm no other work depends on the Phase 2B UI panel or API route.

## 2. Rollback steps

1. **Disable entry points (fastest, no file deletion):**
   - Revert the two lines added to `src/components/pipeline/pipeline-center.tsx` (import and `<NautilusSimulationPanel />`) to remove the UI section.
   - Remove or block `src/app/api/simulation/nautilus/route.ts` (e.g. delete the file) so no simulation API is reachable.
2. **Remove new source files** (only files created by Phase 2B):
   - `src/lib/simulation/` (types, job-validator, result-validator, nautilus-adapter, compare, pipeline)
   - `src/components/pipeline/nautilus-simulation-panel.tsx`
   - `src/app/api/simulation/` (only `nautilus/route.ts`)
3. **Remove Phase 2B experiment/test artifacts (optional):**
   - `experiments/nautilus_poc/service.py`
   - `experiments/nautilus_poc/compare_alpha.py`
   - `experiments/nautilus_poc/fixtures/test_only_RELIANCE_daily_240.csv`
   - `scripts/test_simulation_nautilus.mjs`, `scripts/run_simulation_comparison.mjs`
   - `experiments/nautilus_poc/out/jobs/`, `out/phase2b_*`, `out/alpha_engine_result.json`, `out/api_e2e/`
   - `experiments/alpha_engine_venv/` (separate Python 3.11 venv, test-only)
4. **Do not touch** `engine/alpha/*`, `src/lib/paper*.ts`, `src/lib/risklib.ts`, `src/lib/capital/*`, `src/lib/backtest/*`, `src/lib/engine.ts`, `prisma/schema.prisma`, or the Phase 2A WSL venv (unless separately decommissioning Phase 2A).
5. **Audit/evidence rows** created with `sourceType: "SIMULATION"` may be retained for audit; if removal is required, delete only rows whose `sourceType = 'SIMULATION'` and related `VALIDATE_SIMULATION` stages after owner approval — never delete other evidence.

## 3. Verification after rollback

```bash
bunx tsc --noEmit
python --version   # expect 3.11.9; untouched
experiments/alpha_engine_venv/Scripts/python.exe -m pytest engine/tests/test_backtest.py engine/tests/test_cost_golden.py -q   # if venv kept
```

- Confirm Pipeline Center renders without the Nautilus panel and existing pipeline runs still list.
- Confirm no process listens for simulation requests (no new ports were ever added).
- Confirm `/api/simulation/nautilus` returns 404 after route removal.

## 4. Rollback demonstration status

- **Not executed as a destructive test** (to avoid losing the verified implementation). Rollback is simple because the integration is additive: one small UI edit, one new route, one new lib folder, new scripts/experiments; no schema migration, no modified trading component, no background daemon.
- Recovery of the external service *was* demonstrated: WSL shutdown/recovery after resource exhaustion; process kill/cancel tested; stale job state converted to FAILED; all 55 integration tests still pass on a fresh run.
- A partial demonstration is available by deleting only `out/jobs` state files and confirming `GET /api/simulation/nautilus` shows zero job counters; this has not been formally executed.
