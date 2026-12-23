# SIMULATION_RESULT_SCHEMA.md

**Version:** `schema_version: "2b.1"` — **SIMULATION — NOT LIVE TRADING**
The result is produced by `experiments/nautilus_poc/service.py` and is never trusted until `src/lib/simulation/result-validator.ts` accepts it. Detailed records and the equity curve are returned, not only aggregates.

## 1. Top-level fields

| Field | Meaning |
|---|---|
| `schema_version` | `"2b.1"`; unknown values are rejected |
| `job_id`, `run_id` | must match the submitted job and be non-empty |
| `strategy_id`, `strategy_version` | must equal job values |
| `engine` | `{ name: "nautilus_trader", version: "2.0.0rc11" }` |
| `dataset` | `dataset_id`, `source`, `provenance`, `exchange`, `instrument`, `instrument_type`, `frequency`, `start`, `end`, `classification`, `rows`, `sha256` |
| `config_hash` | must equal job `config_hash` |
| `environment` | must be `"SIMULATION_ONLY"` |
| `status` | `COMPLETED`, `FAILED` or `REJECTED` from the service; anything but `COMPLETED` yields `INVALID_RESULT`/`FAILED`/`REJECTED` |
| `started_at`, `completed_at` | ISO timestamps, completion ≥ start |
| `duration_ms` | service runtime |
| `initial_capital` | must equal job capital, > 0, ≤ owner budget |
| `final_equity` | cash + open position marked to market at final close |
| `gross_pnl` | P&L before fees and slippage |
| `net_pnl` | `final_equity - initial_capital` |
| `total_fees` | sum of fill commissions |
| `slippage_cost` | 0 under the only supported model (`NONE`) |
| `max_drawdown`, `max_drawdown_pct` | from the mark-to-market equity curve |
| `win_rate` | closed winning trades / closed trades (0–1) |
| `profit_factor` | gross profit / gross loss; `999.0` cap when no losses (documented simplification), `null` when no wins or losses |
| `trade_count` | closed positions (`side == FLAT`) |
| `order_count`, `filled_order_count`, `rejected_order_count`, `partial_fill_count` | derived from order/fill reports and checked for consistency |
| `position_count` | number of position records |
| `positions[]`, `orders[]`, `fills[]` | detailed Nautilus report records |
| `equity_curve[]` | `{ ts, equity }` for every daily bar (mark-to-market) |
| `execution_errors[]`, `data_quality_warnings[]` | must be arrays; non-empty `execution_errors` rejects the result |
| `raw_refs` | result file name, buy/sell notional, Nautilus summary |
| `classification_label` | `"SIMULATION — NOT LIVE TRADING"`; tampering is rejected |

Any unknown top-level field causes rejection (`unexpected_fields`).

## 2. Important implementation note: account report is cash, not equity

NautilusTrader's `generate_account_report(venue=...)` returns **cash balances** (the account "total" drops when shares are bought). Using it as equity produced an incorrect final equity (e.g. 89,330 instead of 101,112.70). The service therefore reconstructs a mark-to-market equity curve from bar closes and fill cash flows (qty × close + cash) and computes final equity/drawdown from that. Alpha OS re-verifies the curve's first point (initial capital), last point (final equity), drawdown and P&L arithmetic.

## 3. Example aggregate (comparison job, 300 synthetic bars)

```json
{
  "schema_version": "2b.1",
  "job_id": "compare-nautilus-001",
  "environment": "SIMULATION_ONLY",
  "status": "COMPLETED",
  "initial_capital": 100000.0,
  "final_equity": 101112.70,
  "gross_pnl": 1212.70,
  "net_pnl": 1112.70,
  "total_fees": 100.00,
  "slippage_cost": 0.0,
  "max_drawdown": 1001.20,
  "max_drawdown_pct": 0.9856,
  "win_rate": 1.0,
  "profit_factor": 999.0,
  "trade_count": 2,
  "order_count": 5,
  "filled_order_count": 5,
  "rejected_order_count": 0,
  "partial_fill_count": 0,
  "position_count": 3,
  "data_quality_warnings": ["open position present at end of simulation"]
}
```

Full output (with orders, fills, positions and 301-point equity curve) is in `experiments/nautilus_poc/out/job_compare-nautilus-001_result.json` and `out/phase2b_comparison.json`.

## 4. Failure payloads

- `REJECTED`: emitted by `service.py` for schema failures (also caught earlier by Alpha OS) with `execution_errors`.
- `FAILED`: emitted on runtime exceptions, with `execution_errors` limited to 5 entries; the adapter maps exit code 3 to `FAILED`.
- `INVALID_RESULT`: assigned by Alpha OS when a `COMPLETED` payload fails any independent check; the payload is retained for audit but evidence is marked `REJECTED`.

## 5. Not included (future work)

Real broker identifiers, live order statuses, cash-ledger postings, tax lots, corporate actions, options Greeks or contract metadata. None of these are fabricated or inferred.
