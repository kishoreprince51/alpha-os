"""DuckDB analytical layer for Alpha OS — works alongside Prisma/SQLite.

Provides efficient analytical queries for historical data, factor datasets,
and research workloads while the application database (SQLite) handles
transactional records, order state, and user-facing data.

Do not replace the existing application database. Use as a read-only
analytical overlay with its own Parquet-backed datasets.

Key design points:
- Creates its own DuckDB file (data/alpha_analytics.duckdb)
- Populated via explicit export_parquet() from application data sources
- No SQLite ATTACH dependency (avoids platform-specific driver issues)
- All datasets explicitly versioned; no synthetic data auto-generated
"""

import os
import sys
import json
from pathlib import Path
from typing import Optional, Dict, Any, List, Tuple
import duckdb

# ──────────────────────────────────────────────────────────
# Paths
# ──────────────────────────────────────────────────────────
BASE_DIR = Path(__file__).resolve().parent.parent  # .../PROJECT_ALPHA_SENIOR_TRADER_UPGRADE 2
DATA_DIR = BASE_DIR / "data"
ANALYTICS_DB_PATH = DATA_DIR / "alpha_analytics.duckdb"

# Ensure data directory exists
DATA_DIR.mkdir(parents=True, exist_ok=True)

# ──────────────────────────────────────────────────────────
# DuckDB connection (lazy)
# ──────────────────────────────────────────────────────────
_duck_con: duckdb.DuckDBPyConnection | None = None


def _get_con() -> duckdb.DuckDBPyConnection:
    global _duck_con
    if _duck_con is None:
        ANALYTICS_DB_PATH.parent.mkdir(parents=True, exist_ok=True)
        _duck_con = duckdb.connect(str(ANALYTICS_DB_PATH))
    return _duck_con


def close() -> None:
    global _duck_con
    if _duck_con is not None:
        _duck_con.close()
        _duck_con = None


# ──────────────────────────────────────────────────────────
# Initialise fresh DuckDB instance (empty schema — user populates via export_parquet)
# ──────────────────────────────────────────────────────────


def init_analytics() -> None:
    """Create the DuckDB instance and basic schema tables (empty by design)."""
    global _duck_con
    con = _get_con()
    # Create version table for dataset provenance
    con.execute("""
        CREATE TABLE IF NOT EXISTS _dataset_version (
            dataset_name VARCHAR,
            version VARCHAR,
            record_count BIGINT,
            source VARCHAR,
            PRIMARY KEY (dataset_name)
        )
    """)
    # Placeholder tables — empty until Parquet data is loaded
    con.execute("""
        CREATE TABLE IF NOT EXISTS OHLCV (
            symbol VARCHAR,
            ts TIMESTAMP,
            open DOUBLE,
            high DOUBLE,
            low DOUBLE,
            close DOUBLE,
            volume BIGINT
        )
    """)
    con.execute("""
        CREATE TABLE IF NOT EXISTS Instrument (
            symbol VARCHAR,
            exchange VARCHAR,
            sector VARCHAR,
            market_cap DOUBLE,
            last_price DOUBLE
        )
    """)
    con.execute("""
        CREATE TABLE IF NOT EXISTS FactorData (
            symbol VARCHAR,
            ts TIMESTAMP,
            factor_name VARCHAR,
            factor_value DOUBLE
        )
    """)
    con.execute("""
        CREATE TABLE IF NOT EXISTS _meta (
            key VARCHAR,
            value VARCHAR
        )
    """)
    # Record initialisation
    con.execute("INSERT INTO _meta (key, value) VALUES ('initialised_at', CURRENT_TIMESTAMP)")
    con.execute("INSERT INTO _meta (key, value) VALUES ('source', 'alpha_os_analytics_init')")


# ──────────────────────────────────────────────────────────
# Parquet export / import — the primary data on-ramp
# ──────────────────────────────────────────────────────────


def export_parquet(
    df_or_query,
    parquet_path: str,
    dataset_name: str,
    columns: Optional[List[str]] = None,
) -> Path:
    """Export data to a Parquet file and register it in the DuckDB catalog.

    This is the on-ramp for getting application data into the analytical layer.
    The Parquet file is stored under data/ and registered in the DuckDB instance.

    Parameters
    ----------
    df_or_query : pandas.DataFrame or str (SQL query string)
        Data to export. If a SQL string, it should reference tables already
        registered in DuckDB (created via CREATE TABLE AS SELECT FROM Parquet).
    parquet_path : str
        Relative or absolute path where the .parquet file will be written.
        Relative paths are resolved under data/.
    dataset_name : str
        Name used in the DuckDB _dataset_version catalogue.
    columns : Optional[List[str]]
        Column names if exporting from a SQL query without a DataFrame.

    Returns
    -------
    Path
        Path to the written Parquet file.
    """
    import pandas as pd

    con = _get_con()
    p = DATA_DIR / parquet_path
    p.parent.mkdir(parents=True, exist_ok=True)

    if isinstance(df_or_query, str):
        # SQL-based export — copy data from existing DuckDB table to Parquet
        con.execute(f"COPY ({df_or_query}) TO '{p}' (FORMAT parquet, COMPRESSION zstd);")
        # Register the Parquet file as a DuckDB table referencing the new file
        # Extract table name from the SQL or use dataset_name
        tbl_name = dataset_name
        col_str = ", ".join(
            [f"col_{i}" for i in range(10)]
        )  # placeholder; user should ensure column alignment
        con.execute(
            f"CREATE OR REPLACE TABLE {tbl_name} AS SELECT * FROM read_parquet('{p}')"
        )
    else:
        # Assume pandas DataFrame
        if not isinstance(df_or_query, pd.DataFrame):
            raise TypeError("df_or_query must be a pandas.DataFrame or SQL string")

        df = df_or_query
        if columns and not set(columns).issubset(set(df.columns)):
            raise ValueError(
                f"Columns {set(columns) - set(df.columns)} not in DataFrame"
            )

        # Write Parquet
        df.to_parquet(p, compression="zstd")

        # Register the Parquet file as a DuckDB table
        col_str = ", ".join(df.columns) if columns else ", ".join(df.columns)
        con.execute(
            f"CREATE OR REPLACE TABLE {dataset_name} AS SELECT * FROM read_parquet('{p}')({col_str})"
        )

        # Update dataset version catalogue
        rec_count = len(df)
        con.execute(
            """
            INSERT INTO _dataset_version (dataset_name, version, record_count, source)
            VALUES (?, 'v1.0', ?, 'alpha_os_analytics_export')
            ON CONFLICT (dataset_name)
            DO UPDATE SET version = 'v1.0', record_count = EXCLUDED.record_count
        """,
        (dataset_name, rec_count),
    )

    return p

# ──────────────────────────────────────────────────────────
# Common analytical queries
# ──────────────────────────────────────────────────────────


def query(sql: str, params: Optional[List[Any]] = None) -> List[Tuple[Any, ...]]:
    """Execute a DuckDB SQL query with optional parameterised parameters."""
    con = _get_con()
    if params:
        result = con.execute(sql, params).fetchall()
    else:
        result = con.execute(sql).fetchall()
    return result


def get_recent_bars(
    symbol: str,
    timeframe: str = "1d",
    lookback: int = 100,
) -> List[Dict[str, Any]]:
    """Retrieve recent OHLCV bars from the analytical store.

    Returns empty list if no data — never invents synthetic bars.
    """
    sql = f"""
    SELECT ts, open, high, low, close, volume
    FROM OHLCV
    WHERE symbol = ?
    ORDER BY ts DESC
    LIMIT {lookback}
    """
    rows = query(sql, [symbol])
    bars = []
    for row in rows:
        bars.append(
            {
                "ts": row[0],
                "open": row[1],
                "high": row[2],
                "low": row[3],
                "close": row[4],
                "volume": row[5],
            }
        )
    return bars


def get_universe_snapshot() -> List[Dict[str, Any]]:
    """Return instrument snapshot from the analytical store."""
    sql = "SELECT symbol, exchange, sector, market_cap, last_price FROM Instrument"
    rows = query(sql)
    return [
        {
            "symbol": row[0],
            "exchange": row[1],
            "sector": row[2],
            "market_cap": row[3],
            "last_price": row[4],
        }
        for row in rows
    ]


def get_factor_dataset(
    factor_name: str,
    symbols: Optional[List[str]] = None,
) -> List[Dict[str, Any]]:
    """Return factor data from the analytical store."""
    if symbols:
        placeholders = ", ".join(["?" for _ in symbols])
        sql = f"SELECT symbol, ts, factor_value FROM FactorData WHERE factor_name = ? AND symbol IN ({placeholders}) ORDER BY symbol, ts"
        rows = query(sql, [factor_name] + symbols)
    else:
        sql = "SELECT symbol, ts, factor_value FROM FactorData WHERE factor_name = ? ORDER BY symbol, ts"
        rows = query(sql, [factor_name])

    return [
        {"symbol": row[0], "ts": row[1], "factor_value": row[2]}
        for row in rows
    ]


def get_daily_returns(symbol: str, lookback: int = 252) -> List[Dict[str, Any]]:
    """Calculate daily percentage returns from stored OHLCV data."""
    sql = f"""
    WITH price_series AS (
        SELECT ts, close,
               LAG(close) OVER (ORDER BY ts) AS prev_close
        FROM OHLCV
        WHERE symbol = ?
    )
    SELECT ts,
           CASE WHEN prev_close IS NOT NULL AND prev_close != 0
                THEN (close - prev_close) / prev_close * 100
                ELSE NULL END AS daily_ret_pct
    FROM price_series
    ORDER BY ts ASC
    LIMIT {lookback}
    """
    rows = query(sql, [symbol])
    returns = []
    for row in rows:
        returns.append({"ts": row[0], "daily_ret_pct": row[1]})
    return returns


# ──────────────────────────────────────────────────────────
# Context manager
# ──────────────────────────────────────────────────────────


class AnalyticsSession:
    """Context manager for DuckDB analytical queries."""

    def __init__(self):
        self._con = None

    def __enter__(self):
        init_analytics()
        self._con = _duck_con
        return self

    def __exit__(self, exc_type, exc_val, exc_tb):
        close()
        return False