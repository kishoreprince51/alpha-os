# SIMULATION_JOB_SCHEMA.md

**Environment:** `SIMULATION_ONLY` (mandatory). Validated in Alpha OS before any process is started, then re-validated inside `service.py`. No simulation can exceed the owner-approved budget.

## 1. Required fields

| Field | Type | Rule |
|---|---|---|
| `job_id` | string | matches `^[A-Za-z0-9][A-Za-z0-9._-]{2,79}$`; used in file names (path traversal blocked) |
| `strategy_id` | string | non-empty |
| `strategy_version` | string | non-empty; must match result |
| `engine` | string | must be `"nautilus_trader"` |
| `engine_version` | string | must be `"2.0.0rc11"` |
| `dataset.dataset_id` | string | first 16 hex chars of the fixture file's SHA-256; verified by both TS and Python |
| `dataset.path` | string | `fixtures/*.csv`; resolved path must stay inside `experiments/nautilus_poc/fixtures/` |
| `dataset.source` | string | e.g. `SYNTHETIC_DETERMINISTIC_FIXTURE` |
| `dataset.provenance` | string | free text provenance |
| `dataset.exchange` | string | e.g. `XNSE` (simulated venue) |
| `dataset.instrument` | string | e.g. `RELIANCE`; derivative tokens (`CE`, `PE`, `FUT`, `OPT`, `FNO`, `OPTION`, `FUTURE`) rejected |
| `dataset.instrument_type` | string | must be `EQUITY` (only instrument type activated) |
| `dataset.frequency` | string | must be `1D` |
| `dataset.start`, `dataset.end` | ISO date | valid range, `start < end`; must match result |
| `dataset.classification` | string | TEST_ONLY or VERIFIED_EOD (other values warn; TEST_ONLY fixture is used) |
| `dataset.rows` | number | optional metadata |
| `strategy.type` | string | `BUY_HOLD` or `SMA_CROSS` |
| `strategy.params` | object | e.g. `{ "fast": 20, "slow": 50 }` or `{ "entry_bar": 1, "exit_bar": 299 }` |
| `initial_capital` | number | > 0 and ≤ `owner_approved_budget` |
| `currency` | string | `INR` |
| `owner_approved_budget` | number | > 0 and ≤ hard ceiling 100,000 INR |
| `position_sizing.mode` | string | `FIXED_QTY` |
| `position_sizing.quantity` | integer | > 0 |
| `costs.fee_model` | string | `FIXED_PER_FILL` |
| `costs.fee_per_fill` | number | ≥ 0 (INR per fill) |
| `slippage.model` | string | `NONE` only (other models explicitly rejected) |
| `execution.model` | string | `BAR_MARKET` only |
| `risk.snapshot` | object | configuration snapshot, stored but never applied to Alpha OS risk settings |
| `config_hash` | string | 16 hex chars; must equal Alpha OS canonical SHA-256 of the job without `config_hash` (sorted keys, nested objects sorted) |
| `environment` | string | must be `SIMULATION_ONLY` |

## 2. Capital and budget rules

- The owner-approved simulation budget is a fixed job parameter passed to the engine (`starting_balances`).
- The hard ceiling is 100,000 INR (`MAX_SIMULATION_BUDGET_INR`); `owner_approved_budget` above it is rejected.
- `initial_capital > owner_approved_budget` is rejected in TS before spawn and again in Python.
- The engine cannot choose or increase capital; the result validator requires `result.initial_capital == job.initial_capital` and ≤ budget.

## 3. Example (TEST_ONLY preset)

```json
{
  "job_id": "compare-nautilus-001",
  "strategy_id": "ALPHA-SMA-CROSS",
  "strategy_version": "1.0.0",
  "engine": "nautilus_trader",
  "engine_version": "2.0.0rc11",
  "dataset": {
    "dataset_id": "018bdbe46cf6d640",
    "path": "fixtures/test_only_RELIANCE_daily_240.csv",
    "source": "SYNTHETIC_DETERMINISTIC_FIXTURE",
    "provenance": "Phase 2B deterministic TEST_ONLY generator (not market data)",
    "exchange": "XNSE",
    "instrument": "RELIANCE",
    "instrument_type": "EQUITY",
    "frequency": "1D",
    "start": "2025-01-01",
    "end": "2026-01-01",
    "classification": "TEST_ONLY",
    "rows": 300
  },
  "strategy": { "type": "SMA_CROSS", "params": { "fast": 20, "slow": 50 } },
  "initial_capital": 100000,
  "currency": "INR",
  "owner_approved_budget": 100000,
  "position_sizing": { "mode": "FIXED_QTY", "quantity": 10 },
  "costs": { "fee_model": "FIXED_PER_FILL", "fee_per_fill": 20 },
  "slippage": { "model": "NONE" },
  "execution": { "model": "BAR_MARKET" },
  "risk": { "snapshot": { "max_deploy_pct": 90, "owner_limit_unchanged": true } },
  "config_hash": "<computed by Alpha OS>",
  "environment": "SIMULATION_ONLY"
}
```

## 4. Rejection cases tested

Missing required field; capital above budget; budget above hard ceiling; options instrument (`RELIANCE-24500-CE`); futures instrument (`NIFTY_FUT`); non-EQUITY `instrument_type`; path traversal (`fixtures/../../service.py`); tampered `config_hash`; `environment` not `SIMULATION_ONLY`; unsupported slippage/execution assumptions; invalid `job_id` with path characters. A job rejected before spawn creates no state file.

## 5. Not supported in Phase 2B

Options/F&O and any derivative; intraday frequencies; multi-instrument runs; dynamic/risk-based sizing; percentage fee models; slippage other than NONE; strategies other than `BUY_HOLD` and `SMA_CROSS`. These are rejected explicitly rather than silently approximated.
