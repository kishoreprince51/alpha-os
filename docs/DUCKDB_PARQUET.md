# DuckDB + Parquet Analytical Data Layer — Alpha OS

Status (2026-12-23): **implemented and exercised against the project database.**
Module: `src/lib/duckdb_analytics.py`. Tests: `engine/tests/test_duckdb_analytics.py` (11 tests).

## Overview

Alpha OS keeps two layers:

| Layer | Technology | Purpose |
|-------|-----------|---------|
| Application DB | Prisma + SQLite (`db/custom.db`) | Transactional records, orders, audit, owner data |
| Analytical DB | DuckDB + Parquet (`data/alpha_analytics.duckdb`, `data/parquet/`) | Historical OHLCV, instruments, factors, returns for research |

The analytical layer does not replace the application database. It exports from
SQLite into Parquet + DuckDB and answers multi-symbol research queries.

## Dependencies

- `duckdb>=1.1` in `engine/requirements.txt` (installed in `.venv`).
- No `pyarrow` requirement: DataFrames are registered directly in DuckDB.

## Data pipeline

1. **Read-only SQLite streaming**: `export_instruments_from_sqlite()` and
   `sync_all_from_sqlite()` open `db/custom.db` read-only with `sqlite3`, read
   Prisma `Instrument` and `PriceBar` rows, and write validated Parquet files
   atomically (temporary file then `os.replace`) under `data/parquet/`.
2. **Validation** (`validate_ohlcv_rows`): timestamp parsing, positive prices,
   high/low/envelope invariants, non-negative volume, duplicate `(symbol, ts)`
   detection. Malformed rows are counted and reported (`rejected_rows`); they
   are never silently turned into synthetic data.
3. **Incremental sync**: `_sync_state` stores a per-dataset watermark
   (last timestamp + row count). Re-running sync only appends newer rows.
4. **Provenance**: every export writes `_dataset_version` with dataset name,
   version, record count, source labels, content fingerprint, rejected row
   count and status. Sources such as `MOCK`, `UNOFFICIAL`, `DELAYED`, `LIVE`
   stay attached per row; nothing is relabelled.
5. **Missing datasets**: `get_recent_bars`, `get_symbols`, `get_universe_snapshot`,
   `get_factor_dataset`, `get_daily_returns` return `[]` when the table or data
   is absent. No fake rows are generated.

## Schema

| Table | Purpose |
|-------|---------|
| `ohlcv_daily` | Daily OHLCV bars (`symbol, ts, open, high, low, close, volume, source`) |
| `instruments` | Instrument master snapshot |
| `factor_data` | Factor values (`symbol, ts, factor_name, factor_value`) |
| `_dataset_version` | Dataset provenance/version/fingerprint |
| `_sync_state` | Incremental sync watermark per dataset |

Only allow-listed table identifiers are accepted; values are always bound with
query parameters. `export_parquet` / `import_parquet` are the only Parquet
entry points (atomic write, explicit registration).

## Concurrency, recovery and session

- Connections are thread-local; writes take a module-level lock.
- `AnalyticsSession` is a context manager that opens and closes a session.
- `verify_and_recover()` checks the DuckDB file/table health and rebuilds from
  the Parquet exports when a table is missing or corrupt.

## Real run evidence (2026-12-23)

Command: `.venv/Scripts/python.exe` calling `sync_all_from_sqlite()` against the
project database `db/custom.db` (read-only).

- Instruments exported: **43**
- `ohlcv_daily`: **21,471 accepted rows**, **40 malformed seeded MOCK rows
  rejected and counted**, **43 symbols**
- Dataset fingerprint (prefix): `b5842dbb…`
- `verify_and_recover()` result: OK

The 40 rejected rows are pre-existing malformed `MOCK` bars in the seeded
database. They stay out of the analytical tables and are recorded in
provenance. They were not edited in the source database.

## Test evidence

`engine/tests/test_duckdb_analytics.py` (11 tests, all passed in the combined
`test_duckdb_analytics.py + test_optuna_integration.py` run: 23 passed):

- empty database initialisation
- real historical data export from SQLite
- Parquet round-trip integrity
- multi-symbol queries
- duplicate and malformed record handling
- dataset versioning/provenance
- concurrent operations (thread-safe writes)
- verify/recovery path
- missing-data behaviour returns empty results

## Limitations

- Daily bars are the only timeframe exported from SQLite today; the `5m` rows
  in `PriceBar` are not yet exported as a separate dataset.
- Corporate-action adjustment is **not** applied inside DuckDB. Use
  `engine/alpha/corporate_actions.py` (tested) to build adjusted research bars
  before factor work; raw bars stay the source of truth.
- DuckDB does not `ATTACH` the SQLite file; sync goes through explicit
  Parquet export/import.
- The analytical layer is a Python library; there is no HTTP/UI endpoint for it
  yet. UI integration is not implemented.
