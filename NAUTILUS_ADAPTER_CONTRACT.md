# NAUTILUS_ADAPTER_CONTRACT.md

Date: 2026-12-20
Boundary: one-way, simulation only. NautilusTrader never writes to Alpha OS records.

## Flow
1. Alpha OS produces an immutable simulation request: allowed historical bars (with provenance, classification, integrity status) + strategy ID/version + initial simulated capital (<= owner-assigned limit; never larger).
2. Isolated Nautilus service runs and writes a result JSON to its own out/ folder.
3. Alpha OS reads the result JSON, validates the contract, and records it as evidence. It does not import orders, fills or positions into trading ledgers.

## Result contract (JSON)
Required keys (implemented by `experiments/nautilus_poc/poc.py`):
- `run_id` (UUID)
- `environment` = `SIMULATION_ONLY`
- `strategy_id`, `strategy_version`
- `engine` = `{name: "nautilus_trader", version}`
- `dataset` = `{dataset_id, classification, source, exchange, instrument, instrument_type, frequency, rows}`
- `simulation` = `{start, end, config_hash, initial_simulated_capital, currency, elapsed_secs}`
- `summary` (engine summary), `stats_pnls`
- `orders[]`, `fills[]`, `positions[]`, `account[]`
- `total_orders`, `total_positions`

Additional fields required for production-grade use (to add in Phase 2B):
gross_pnl, net_pnl, fees_total, slippage_assumption, drawdown, rejected_orders, execution_errors, data_quality_warnings, final_status, retrieval timestamps, retention status.

## Alpha OS verification before accepting evidence
- environment must equal SIMULATION_ONLY.
- engine version must equal the pinned version.
- dataset classification must be a permitted label; TEST_ONLY results are never strategy-validation evidence.
- strategy ID/version and dataset ID must match the request.
- config hash must match the approved request config.
- initial simulated capital must be <= owner-assigned limit.
- totals must reconcile: starting capital + net P&L = final balance (within rounding), orders/fills/positions consistent.
- rejected orders and execution errors must be surfaced, never hidden.
- Any mismatch → reject evidence record with reason.

## Prohibitions
- No direct DB writes from Nautilus.
- No automatic promotion of simulation output to paper or live records.
- No broker credentials passed to the isolated service.
