# PHASE 3 SECURITY AND RISK REVIEW

Date: 2026-12-21. Scope: 13-stage validation API, runner, persistence, revalidation, dashboard. **Internal review only; no independent security reviewer was available.**

## 1. Authority boundaries (verified in code and tests)

| Boundary | State |
|---|---|
| Central Risk Manager | Unchanged; not imported or modified by validation |
| Capital ledger / owner capital | Unchanged; validation can only read supplied capital config |
| OMS / paper orders / broker | Unchanged; validation writes no order, fill, position or account row |
| `StrategyRegistry` | Never written; no automatic promotion; `eligibilityStatus` untouched |
| Live execution | No live-order endpoint, credential field or activation control exists |
| Paper trading | Existing Alpha OS paper system remains the only paper authority |

TS static tests check that `src/lib/validation/service.ts` has no `strategyRegistry`, paper/risk/capital table writes and no pipeline mutation; the Python package scan checks for broker/live/DB/network calls and `place_order`/`live_order`/`sqlite3`/`requests`/`urllib`.

## 2. API and authentication

- `GET` and `POST /api/validation/strategy` both call `ownerGuard()` (verified statically; route is Node runtime).
- `POST` actions: `run`, `status`. Unknown actions fail `400`. No action can enable live trading, change capital, promote a strategy or bypass a gate.
- All runs, request rejections, engine failures, output rejections, persisted decisions, stale-evidence events and API errors write `AuditLog` entries.
- Engine input is passed as JSON on stdin with `execFile` (no shell interpolation). The runner uses the isolated venv, not a shell.
- Engine output is independently shape-checked. The request fails closed if `live_trading_authorized !== false`, `automatic_promotion !== false`, a stage status is invalid, fewer/more than 13 stages exist, criteria are missing or the final decision is not an allowed enum.
- Request validator rejects live/broker/API/auto-promote keys anywhere in the payload, unsupported timeframes, unknown data classifications, unpinned versions, parameter selection on the test period and gate values below hard floors.

## 3. Data governance

- Dataset classification is mandatory: `VERIFIED_EOD`, `VERIFIED_EXCHANGE`, `TEST_ONLY`, `MOCK`, `UNVERIFIED`.
- Only verified classes can satisfy paper qualification. Synthetic TEST_ONLY fixtures are isolated under `experiments/validation/fixtures/`, labelled `TEST_ONLY`, and can never qualify.
- Provenance, licence, provider, instrument, exchange, period and dataset fingerprint are stored in every stage evidence record and the experiment record.
- No restricted exchange data was added, redistributed or used for training. No network data fetch exists in the validation code.
- Old evidence after a material change is marked `STALE`; old run/stage rows are not edited or deleted.

## 4. Risk controls tested

- Gates cannot be bypassed by positive returns, ML metrics, committee approval or an AI agent. Property tests cover 400 random stage combinations.
- Paper gate enforces owner capital, order notional limits, central risk approval, stale-feed handling and execution slippage tolerance.
- Stage 13 requires an independent reviewer, all evidence roles, explicit risks/limitations and committee votes; a committee rejection forces `REJECTED`.
- Live trading is refused everywhere: flags are hard-coded false and the output validator rejects any contrary claim.

## 5. Residual risks and findings

1. **No independent reviewer / no external security audit.** Stage 13 evidence is implemented but cannot be genuinely produced here. Qualification remains impossible without a real independent review.
2. **No genuine verified dataset in this phase.** End-to-end evidence is synthetic; no strategy is qualified.
3. **No live API/browser run of the new route/UI in this phase.** Typecheck and build cover compilation; route behaviour under a running server was not exercised.
4. **Build warning:** Turbopack reports dynamic filesystem access in `runner.ts` (`fs.existsSync` on an absolute Python path) traces the whole project. This is a deployment-size concern, not an authority or data-exposure issue. A future change can scope/ignore this path.
5. **NautilusTrader is RC and simulation-only.** Its comparison is evidence, not authority.
6. **ML registry entries are EXPERIMENTAL.** No drift alerting; no production model is approved.

## 6. Conclusion

No new security or capital authority was introduced. Live execution remains absent. Residual risks above are conditions on Phase 3 acceptance, not silent failures.
