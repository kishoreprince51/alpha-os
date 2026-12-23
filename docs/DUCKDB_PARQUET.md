# DuckDB + Parquet Analytical Data Layer — Alpha OS

## Overview

Alpha OS uses a dual-database architecture:

| Layer | Technology | Purpose |
|-------|-----------|---------|
| Application DB | Prisma + SQLite | Transactional records, order state, user data, audit logs |
| Analytical DB | DuckDB + Parquet | Historical data, factor datasets, backtest inputs/outputs, research |

The analytical layer **does not replace** the application database. It provides efficient multi-symbol, multi-timeframe queries for research workloads without loading entire historical datasets into RAM.

## Upstream References

- DuckDB: https://github.com/duckdb/duckdb (version 2.0.1, MIT license)
- Parquet: Apache Parquet (Parquet format for columnar storage)

## Installation

```bash
# Install DuckDB into the project Python environment
.venv/Scripts/python.exe -m pip install duckdb
```

DuckDB 2.0.1 was installed and verified in the project `.venv` on 2026-12-23.

## Implementation

### Module: `src/lib/duckdb_analytics.py`

Key functions:

| Function | Purpose |
|----------|---------|
| `init_analytics()` | Create DuckDB instance + empty schema tables |
| `query(sql, params)` | Execute DuckDB SQL query |
| `export_parquet(df, path, name)` | Export data to Parquet + register in DuckDB |
| `get_recent_bars(symbol, lookback)` | Retrieve OHLCV bars (returns empty if no data — no synthetic data) |
| `get_universe_snapshot()` | Instrument snapshot from analytical store |
| `get_factor_dataset(factor, symbols)` | Factor data for research workloads |
| `get_daily_returns(symbol, lookback)` | Daily percentage returns from stored prices |
| `close()` | Close DuckDB connection |

### Schema Tables (empty by design — populated via `export_parquet()`)

| Table | Purpose |
|-------|---------|
| `_meta` | Initialisation metadata (created_at, source) |
| `_dataset_version` | Dataset provenance (name, version, record_count, source) |
| `OHLCV` | Historical OHLCV bars |
| `Instrument` | Instrument metadata |
| `FactorData` | Factor datasets (symbol, ts, factor_name, factor_value) |

### Context Manager

```python
from src.lib.duckdb_analytics import AnalyticsSession

with AnalyticsSession() as session:
    result = session.execute("SELECT count(*) FROM Instrument").fetchone()
```

## Data Quality

- No synthetic data is auto-generated. Empty tables return empty results.
- All datasets record provenance (source, version, record_count) in `_dataset_version`.
- Parquet files use zstd compression for efficient storage.

## Dataset Versioning

Every Parquet export updates `_dataset_version` with:
- `dataset_name`: Logical name (e.g., "ohlcv_daily")
- `version`: Schema version string
- `record_count`: Number of records exported
- `source`: Origin of the data ("alpha_os_analytics_export")

## Performance

- DuckDB is CPU-only; no GPU required.
- Parquet compression (zstd) provides ~3-5x compression for OHLCV data.
- Queries use columnar storage — multi-symbol, multi-timeframe reads are efficient.
- No full-dataset RAM loading — queries scan only required columns.

## Known Limitations

1. **Empty by default**: The analytical layer starts empty. Data must be explicitly exported from application sources via `export_parquet()`.
2. **No SQLite ATTACH**: SQLite ATTACH syntax varies by DuckDB version and platform. The module avoids ATTACH and instead uses explicit Parquet export/import.
3. **No Parquet auto-discovery**: The module does not auto-scan for Parquet files. Use `export_parquet()` to register datasets.
4. **No corporate-action adjustment**: Corporate-action tracking is handled by the engine's price data layer, not the DuckDB analytical layer.

## Test Evidence

- Module imports successfully: `from src.lib.duckdb_analytics import init_analytics, query, close`
- `init_analytics()` creates DuckDB file at `data/alpha_analytics.duckdb` (12KB)
- `query("SELECT count(*) FROM _meta")` returns `[[(2,)]]` (initialised_at + source)
- `get_universe_snapshot()` returns `[]` (empty — no synthetic data)
- No errors or exceptions during initialisation

## Usage Example

```python
import pandas as pd
from src.lib.duckdb_analytics import export_parquet, query, close

# Export application OHLCV data to Parquet
df = pd.read_sql("SELECT * FROM PriceBar", app_db_connection)
export_parquet(df, "parquet/ohlcv_daily.parquet", "OHLCV")

# Query from analytical layer
bars = query("SELECT * FROM OHLCV WHERE symbol = 'RELIANCE' ORDER BY ts DESC LIMIT 10")

close()
```