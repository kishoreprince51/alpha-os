# RESULT_VALIDATION_RULES.md

**SIMULATION — NOT LIVE TRADING.** Alpha OS never trusts external simulation output. `src/lib/simulation/result-validator.ts` runs after every service invocation and on every status retrieval that includes the job. A service exit code 0 or HTTP 200 is **not** success.

## 1. Outcome states

| Condition | State |
|---|---|
| All checks pass and `status == "COMPLETED"` | `COMPLETED` (evidence may be recorded as `VERIFIED`) |
| Engine reports `FAILED` and checks fail | `FAILED` |
| Engine reports `REJECTED` (pre-execution) and checks fail | `REJECTED` |
| Engine claims success but any check fails | `INVALID_RESULT` (never marked successful) |

`validateSimulationResult` returns `{ state, valid, errors, warnings, checks }`; every failure appears in `errors` and each named check in `checks`.

## 2. Mandatory checks

**Structure and identity**
- Result must be a JSON object.
- Any field outside the documented schema → `unexpected_fields` rejection (blocks injected fields such as `new_capital_limit`, `broker_order_id`).
- All required fields present and non-null.
- `schema_version == "2b.1"`; `environment == "SIMULATION_ONLY"`.
- `job_id == job.job_id`; `run_id` non-empty (≥ 8 chars).
- `strategy_id` and `strategy_version` equal the job.
- `engine.name == "nautilus_trader"`; `engine.version == "2.0.0rc11"`.
- `config_hash == job.config_hash`.
- `classification_label`, if present, must be `"SIMULATION — NOT LIVE TRADING"`.

**Dataset / provenance / instrument**
- `dataset.dataset_id` equals job; `dataset.sha256` starts with `dataset_id` (fixture content hash).
- `dataset.source` and `provenance` equal job values.
- `dataset.instrument` and `instrument_type` equal job; `instrument_type == "EQUITY"`.
- `dataset.exchange` equals job; date range `start`/`end` equals job.

**Timestamps and capital**
- `started_at`/`completed_at` parse and completion ≥ start.
- `initial_capital` equals job capital (±0.01) and is positive and ≤ `owner_approved_budget`.
- `final_equity` numeric and ≥ 0.

**Records**
- `orders`, `fills`, `positions`, `equity_curve` are arrays.
- Order ids unique and non-empty; order status in the known Nautilus vocabulary (e.g. FILLED, REJECTED, PARTIALLY_FILLED, CANCELED) — unknown statuses such as `EXECUTED_LIVE` rejected.
- Fill `event_id` unique non-empty; `last_qty > 0`, `last_px > 0`, `commission ≥ 0`, side BUY or SELL.
- `order_count == orders.length`; `filled_order_count` equals FILLED orders; `rejected_order_count` equals REJECT-/REJECTED orders; `partial_fill_count` equals orders with more than one fill.
- Every FILLED order has a fill record and every fill references an existing order.
- `trade_count` equals closed (`side == FLAT`) positions; `position_count`, if present, equals `positions.length`.
- Position quantities non-negative; FLAT positions must have quantity 0.

**Financial arithmetic**
- `net_pnl == final_equity - initial_capital` (±0.05).
- `gross_pnl == net_pnl + total_fees + slippage_cost` (±0.05).
- `total_fees == sum(fill commissions)` (±0.05).
- `slippage_cost == 0` when job slippage model is `NONE` (other models are rejected at job validation).
- `max_drawdown ≥ 0` and equals the maximum peak-to-trough of the supplied equity curve (±0.5).
- Equity curve first point equals initial capital (±0.05); last point equals final equity (±1.0); at least 2 points; all numeric.
- `win_rate` in [0, 1]; `profit_factor` numeric ≥ 0 or null.
- Count fields non-negative integers.

**Completion and errors**
- `status == "COMPLETED"` required; RUNNING/QUEUED/FAILED/REJECTED results are `INVALID_RESULT`.
- `execution_errors` and `data_quality_warnings` are arrays; non-empty `execution_errors` rejects the result.
- Warnings (e.g. `open position present at end of simulation`) are surfaced, not hidden.

## 3. Tamper cases verified by tests

Net P&L mismatch; gross P&L mismatch; fees not equal to fill commissions; initial capital mismatch and over-budget; drawdown mismatch; FLAT position with non-zero quantity; negative fill price / invalid side; partial-fill count mismatch (and correct recount accepted); nonzero slippage under `NONE`; duplicate fill event; duplicate order id; unexpected field; missing required field; wrong job/run/config hash; wrong strategy version; wrong provenance/instrument/date range; non-COMPLETED statuses; unsupported order status; tampered environment/label; `trade_count` mismatch.

## 4. Known limits of the validator

- It cannot detect a fully self-consistent fabricated result created by a compromised engine that knows the job and fixture (for example, inventing realistic orders, fees, equity curve and hash-consistent values). Trust relies on the isolated local process, fixture hash verification and owner-only invocation; cryptographic attestation of the engine process is not implemented.
- `profit_factor` is capped at `999.0` by the service when there are no losing trades; this is a simplification, not a standard definition.
- P&L is not independently recomputed from raw fills by the validator beyond fee totals, arithmetic identity, equity-curve endpoints/drawdown, and position/trade counts. Full independent replay of the Nautilus matching engine is out of scope for Phase 2B.
- Partial-fill/liquidity scenarios are not generated by the current service configuration; only count consistency is tested synthetically.
