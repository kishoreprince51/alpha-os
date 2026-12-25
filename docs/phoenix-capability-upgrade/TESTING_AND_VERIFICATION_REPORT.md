# Testing and Verification Report

Date: 2026-12-25 (IST). All results below are from commands actually executed in this workspace; nothing is claimed without a recorded outcome.

## 1. Python engine tests

Command:

```
cd engine && ../.venv/Scripts/python.exe -m pytest \
  tests/test_phoenix_upgrade.py tests/test_engine_modules.py \
  tests/test_trade_decision_fno.py tests/test_backtest.py \
  tests/test_research_infra.py -q
```

Result: **68 passed in 78.59s**, exit code 0.

`engine/tests/test_phoenix_upgrade.py` contains 10 tests:
- `test_scanner_rules_nested_and_or_ranks_and_explains` — repeatable evaluation, nested AND/OR logic, evidence, composite ranking reused;
- `test_scanner_rules_multi_timeframe_and_determinism` — weekly `TIMEFRAME` wrapper and deterministic results;
- `test_scanner_rules_reject_bad_rulesets_and_skip_short_history` — validation errors and short-history skip;
- `test_scanner_presets_are_valid` — all four presets validate and run;
- `test_max_pain_picks_minimum_payout_strike` — minimiser and pain table consistency;
- `test_oi_buildup_classifies_all_four_states_and_unknown` — all states + UNKNOWN for missing prior data;
- `test_fno_strategy_catalogue_supports_required_structures_and_scenarios` — required structures exist, validate, scenarios present;
- `test_backtest_reports_extended_metrics` — net profit, CAGR, recovery factor, exposure, Sortino, expectancy, avg win/loss;
- `test_market_intelligence_sections_and_regime_metadata` — indices, breadth, highs/lows, volume, sectors, regime metadata, honest institutional unavailability;
- `test_market_reports_are_deterministic_and_honest` — all six report kinds, deterministic output.

The full `engine/tests/` suite was **not** run (out of scope for this change). Related existing files (`test_engine_modules.py`, `test_trade_decision_fno.py`, `test_backtest.py`, `test_research_infra.py`) passed.

## 2. TypeScript typecheck

Command: `bunx tsc --noEmit`

Result: **exit code 0**, no output.

## 3. Lint (changed files only)

Command: `bunx eslint <14 changed/new TS/TSX files>` (components, routes, libs, instrumentation).

Result: **exit code 0**, no errors or warnings. Full-repository `bun run lint` was not run.

## 4. Database migration

Command: `bun run db:migrate`

Result: **OK** — backup taken, 35 statements applied (3 new tables + 8 indexes), all 34 guarded table counts preserved, FTS tables preserved, `integrity_check: ok`, `foreign_key_check: clean` (68.3s).

Post-migration state check with the Prisma client: `ScanDefinition`, `ScanSignal`, `MarketReport` present; existing tables unchanged.

## 5. Production build

Command: `bun run build`

Result: **EXIT=0**.
- `✓ Compiled successfully in 13.1min`
- TypeScript step completed (`Running TypeScript ... ✓`)
- Route table includes `/api/fno`, `/api/fno/analyze`, `/api/market-intelligence`, `/api/scan/definitions`, `/api/scan/run`
- `[copy-assets] copied .next/static -> .next/standalone/.next/static` and `public` copied
- Non-fatal warnings only: Turbopack warns about dynamic filesystem/child_process tracing in pre-existing `src/lib/engine.ts` and `src/lib/validation/runner.ts`.

Note: build is slow on this machine (~13 min compile). The build ran after the dev server was stopped to avoid `.next` conflicts.

## 6. HTTP API smoke test (real dev server, loopback)

Server: `AUTH_DEV_BYPASS=1 bun run dev` on `127.0.0.1:3000`; requests carried `x-alpha-dev-bypass: 1` (bypass active only with `AUTH_DEV_BYPASS=1`, non-production, loopback). Without the bypass header, `GET /api/market-intelligence` and `GET /api/scan/definitions` returned **401 UNAUTHENTICATED** (auth gate confirmed).

| Call | Result | Key observed values |
|---|---|---|
| `GET /api/scan/definitions` | 200 | 0 definitions initially; 4 presets returned (`MOMENTUM_BREAKOUT`, `OVERSOLD_REVERSAL`, `VOLUME_ABOVE_50DMA`, `RS_LEADERS`) |
| `POST /api/scan/definitions` (save momentum ruleset, NSE, limit 100, top_n 10) | 200 | created definition v1 |
| `POST /api/scan/run {definitionId}` (momentum preset) | 200 | universe 40, matched 0 (valid no-match outcome on mock bars), duration ~18 s; honest empty result, no fabrication |
| `POST /api/scan/run {definitionId}` again | 200 | matched 0, new 0 |
| `POST /api/scan/definitions` (newVersion with weekly RSI + volume 1.2) | 200 | v2, `parentId` = v1 id |
| `POST /api/scan/definitions` (schedule enabled, 15 min) | 200 | `scheduleEnabled: true`, `scheduleEveryMin: 15` |
| `POST /api/scan/run {definitionId: v2}` (weekly timeframe) | 200 | evaluated OK, matched 0 |
| `POST /api/scan/definitions` (clone) | 200 | "Smoke clone" v1 |
| `POST /api/scan/definitions` (delete clone) | 200 | `deleted: true` |
| Ad-hoc `POST /api/scan/run` easy ruleset (close > 0, limit 10, top_n 5) — run 1 | 200 | matched 10, **new 5**, suppressed 0, telegram `NOT_SENT` (unconfigured), symbols e.g. CANBK, AXISBANK, BAJFINANCE |
| Same ad-hoc run — run 2 | 200 | matched 10, **new 0, suppressed 5** — duplicate-signal suppression verified end to end |
| `GET /api/scan/run` | 200 | signals and runs feed returned (10 signals, 6 runs during test) |
| `GET /api/fno?symbol=NIFTY50` | 200 | `label: SIMULATED`, `source: MOCK`, 1 expiry, 30 chain rows, max pain 24000, OI buildup summary `{LONG_BUILDUP:5, SHORT_BUILDUP:7, SHORT_COVERING:7, LONG_UNWINDING:11}`, IV analytics status UNKNOWN with `iv_percentile: null` |
| `POST /api/fno/analyze` (LONG_CALL, ATM CE, dte 7) | 200 | `status: OK`, payoff curve 121 points, max profit 295,086.75, max loss −4,913.25, breakeven 24,196.53, portfolio greeks delta 13.2025 / gamma 0.020025 / theta −408.5775 / vega 330.66, margin approx 4,913.25, 7 scenarios |
| `GET /api/market-intelligence` | 200 | indices BANKNIFTY 51,500 −2.19% SIDEWAYS, NIFTY50 24,000 −1.44% DOWN; regime BEAR_TRENDING, confidence 85, historical validation available (5 points); breadth adv 12 / dec 28, A/D 0.4286, above 20-SMA 12.5%; 52w highs/lows 0/2; avg volume ratio 1.14; 10 sectors; institutional `available:false`, source `NONE` |
| `POST /api/market-intelligence {kind:"POST_MARKET"}` | 200 | report "Post-market report", `data_label: DERIVED_FROM_LOCAL_BARS`, body 2,502 chars, sections `[indices, breadth, sectors, regime]`, persisted `MarketReport` and `NoticeboardPost` (both ids returned) |
| `GET /api/backtest` | 200 | existing runs/strategies returned |
| `POST /api/backtest` (RELIANCE, SMA_CROSS, 300d, ₹1,00,000) | 200 | verdict `INSUFFICIENT_EVIDENCE`; test metrics include `avg_loss, avg_win, cagr_pct, expectancy_rs, exposure_pct, max_drawdown_pct, n_trades, net_profit_rs, net_return_pct, profit_factor, recovery_factor, sharpe, sortino, win_rate_pct`; 3 OOS folds; dataSource MOCK |

Scheduler startup was confirmed in the dev log: `[scanner] rule-scan scheduler started (60s tick; only scheduled definitions run)`.

### Cleanup after smoke test

All test artifacts were removed: the two smoke definitions were deleted through the API; `ScanSignal` (5), `ScanRun` (6), `MarketReport` (1), `NoticeboardPost` (1) and the smoke `BacktestRun` (1) were deleted directly in SQLite after stopping the dev server; `integrity_check: ok`. Audit log entries remain as an append-only trail.

## 7. Not executed / not verified

- **No browser or E2E UI run.** The new frontend components compile, typecheck and lint, but no page was opened in a browser in this session, so visual layout, interaction and responsiveness are **not verified**.
- Full `bun run scripts/api_test.mjs` and other project test scripts were not run.
- No performance/load benchmark was run (observed scan durations: ~18–24 s for a 40-symbol/3-condition momentum preset through the engine CLI; market intel GET ~13.7 s server time (compilation excluded); these are single observations, not benchmarks).
- No real authentication session was used for the smoke test (dev loopback bypass only); cookie-session behaviour on new routes relies on the shared `ownerGuard()` used by existing routes.
- Security audit of the whole repository was not run; only the new/changed code paths were reviewed.
