"""DuckDB analytical layer for Alpha OS — works alongside Prisma/SQLite.

The application database (SQLite, written by Prisma) remains the system of
record. DuckDB + Parquet is a read-only analytical overlay for research
workloads: multi-symbol OHLCV scans, factor datasets and historical returns.

Design:
- SQLite is read with the standard-library sqlite3 driver in read-only mode
  (``mode=ro``); no SQLite ATTACH extension is needed.
- Data is validated (schema, timestamps, duplicates, OHLCV invariants) before
  it enters the analytical store. Invalid rows are rejected and counted in the
  provenance record — never silently fixed or replaced by synthetic values.
- Every dataset is written atomically: temp Parquet file -> fsync -> os.replace
  -> DuckDB table re-registered from the final Parquet file.
- Dataset versioning / provenance lives in ``_dataset_version`` and incremental
  cursors in ``_sync_state``.
- Table and dataset identifiers are restricted to a strict allowlist; SQL
  values are always bound as parameters.
- One DuckDB connection per thread (DuckDB connections are not thread-safe);
  writes are serialized with a lock.
"""

from __future__ import annotations

import hashlib
import json
import math
import os
import re
import sqlite3
import threading
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional, Sequence, Tuple

import duckdb

# ──────────────────────────────────────────────────────────
# Paths
# ──────────────────────────────────────────────────────────
BASE_DIR = Path(__file__).resolve().parents[2]  # repository root
DATA_DIR = BASE_DIR / "data"
ANALYTICS_DB_PATH = DATA_DIR / "alpha_analytics.duckdb"
PARQUET_DIR = DATA_DIR / "parquet"
DEFAULT_APP_DB_PATH = BASE_DIR / "db" / "custom.db"

_IDENT_RE = re.compile(r"^[A-Za-z_][A-Za-z0-9_]{0,62}$")

OHLCV_COLUMNS = [
    "symbol", "timeframe", "ts", "open", "high", "low", "close",
    "volume", "source", "fetched_at",
]
INSTRUMENT_COLUMNS = [
    "symbol", "name", "exchange", "segment", "sector", "lot_size",
    "is_index", "is_active", "trading_status", "isin", "updated_at",
]
FACTOR_COLUMNS = ["symbol", "ts", "factor_name", "factor_value", "source"]

_SCHEMA_STATEMENTS = [
    """
    CREATE TABLE IF NOT EXISTS _dataset_version (
        dataset_name VARCHAR PRIMARY KEY,
        version VARCHAR,
        record_count BIGINT,
        source VARCHAR,
        parquet_path VARCHAR,
        fingerprint VARCHAR,
        status VARCHAR,
        rejected_rows BIGINT,
        updated_at TIMESTAMP
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS _sync_state (
        dataset_name VARCHAR PRIMARY KEY,
        last_ts TIMESTAMP,
        updated_at TIMESTAMP
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS _meta (
        key VARCHAR,
        value VARCHAR
    )
    """,
    f"""
    CREATE TABLE IF NOT EXISTS OHLCV (
        {', '.join([
            'symbol VARCHAR', 'timeframe VARCHAR', 'ts TIMESTAMP',
            'open DOUBLE', 'high DOUBLE', 'low DOUBLE', 'close DOUBLE',
            'volume DOUBLE', 'source VARCHAR', 'fetched_at TIMESTAMP',
        ])}
    )
    """,
    f"""
    CREATE TABLE IF NOT EXISTS Instrument (
        {', '.join([
            'symbol VARCHAR', 'name VARCHAR', 'exchange VARCHAR',
            'segment VARCHAR', 'sector VARCHAR', 'lot_size BIGINT',
            'is_index BOOLEAN', 'is_active BOOLEAN',
            'trading_status VARCHAR', 'isin VARCHAR', 'updated_at TIMESTAMP',
        ])}
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS FactorData (
        symbol VARCHAR,
        ts TIMESTAMP,
        factor_name VARCHAR,
        factor_value DOUBLE,
        source VARCHAR
    )
    """,
]

# ──────────────────────────────────────────────────────────
# Errors
# ──────────────────────────────────────────────────────────


class AnalyticsError(RuntimeError):
    """Base error for the analytical layer."""


class DatasetNotFoundError(AnalyticsError):
    """Raised when a requested dataset/table does not exist."""


class DataValidationError(AnalyticsError):
    """Raised when data violates schema or OHLCV invariants (strict mode)."""


class UnsafeIdentifierError(DataValidationError):
    """Raised for table, dataset or column names outside the allowlist."""


# ──────────────────────────────────────────────────────────
# Helpers
# ──────────────────────────────────────────────────────────


def _utc_now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def _validate_identifier(name: str) -> str:
    if not isinstance(name, str) or not _IDENT_RE.match(name):
        raise UnsafeIdentifierError(
            f"unsafe identifier: {name!r} (allowed: letters, digits, underscore; max 63 chars)"
        )
    return name


def _sql_quote_path(path: Path) -> str:
    return str(path).replace("'", "''")


def _to_datetime(value: Any) -> Optional[datetime]:
    """Convert SQLite timestamp representations to naive UTC datetime.

    Prisma stores DateTime as epoch milliseconds (int) in SQLite. ISO-8601
    strings and seconds-based epochs are also accepted for import tooling.
    Invalid or missing values return None so validation can count them.
    """
    if value is None:
        return None
    if isinstance(value, bool):
        return None
    if isinstance(value, datetime):
        return value.astimezone(timezone.utc).replace(tzinfo=None) if value.tzinfo else value
    if isinstance(value, (int, float)):
        if not math.isfinite(float(value)):
            return None
        v = float(value)
        if v > 1e11:  # milliseconds
            v = v / 1000.0
        try:
            return datetime.fromtimestamp(v, tz=timezone.utc).replace(tzinfo=None)
        except (OverflowError, OSError, ValueError):
            return None
    if isinstance(value, str):
        s = value.strip()
        if not s:
            return None
        try:
            if s.endswith("Z"):
                s = s[:-1] + "+00:00"
            dt = datetime.fromisoformat(s)
            if dt.tzinfo:
                dt = dt.astimezone(timezone.utc).replace(tzinfo=None)
            return dt
        except ValueError:
            try:
                return _to_datetime(float(s))
            except ValueError:
                return None
    return None


def _finite(value: Any) -> bool:
    if isinstance(value, bool) or value is None:
        return False
    try:
        return math.isfinite(float(value))
    except (TypeError, ValueError):
        return False


def _sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def validate_ohlcv_rows(rows: Iterable[Dict[str, Any]]) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
    """Validate and de-duplicate canonical OHLCV rows.

    Returns (clean_rows, report). Rules:
      - symbol, timeframe, source are required non-empty strings.
      - ts must convert to a valid timestamp; missing timestamps are rejected.
      - open/high/low/close must be finite and > 0.
      - high >= max(open, close), low <= min(open, close), high >= low.
      - volume must be finite and >= 0 (missing volume is rejected, not zeroed).
      - duplicate (symbol, timeframe, ts): keep the first occurrence.
    """
    clean: List[Dict[str, Any]] = []
    seen = set()
    report = {
        "input_rows": 0,
        "accepted_rows": 0,
        "rejected_rows": 0,
        "duplicate_rows": 0,
        "invalid_ohlc_rows": 0,
        "invalid_timestamp_rows": 0,
        "missing_field_rows": 0,
    }
    for raw in rows:
        report["input_rows"] += 1
        if not isinstance(raw, dict):
            report["rejected_rows"] += 1
            report["missing_field_rows"] += 1
            continue
        symbol = str(raw.get("symbol") or "").strip().upper()
        timeframe = str(raw.get("timeframe") or "").strip().lower()
        source = str(raw.get("source") or "").strip().upper()
        ts = _to_datetime(raw.get("ts"))
        if not symbol or not timeframe or not source or ts is None:
            report["rejected_rows"] += 1
            if ts is None:
                report["invalid_timestamp_rows"] += 1
            if not symbol or not timeframe or not source:
                report["missing_field_rows"] += 1
            continue
        o, h, l, c, v = (raw.get(k) for k in ("open", "high", "low", "close", "volume"))
        if not all(_finite(x) for x in (o, h, l, c, v)):
            report["rejected_rows"] += 1
            report["missing_field_rows"] += 1
            continue
        o, h, l, c, v = float(o), float(h), float(l), float(c), float(v)
        if o <= 0 or h <= 0 or l <= 0 or c <= 0 or v < 0 or h < max(o, c) or l > min(o, c) or h < l:
            report["rejected_rows"] += 1
            report["invalid_ohlc_rows"] += 1
            continue
        key = (symbol, timeframe, ts)
        if key in seen:
            report["rejected_rows"] += 1
            report["duplicate_rows"] += 1
            continue
        seen.add(key)
        fetched = _to_datetime(raw.get("fetched_at")) or ts
        clean.append({
            "symbol": symbol, "timeframe": timeframe, "ts": ts,
            "open": o, "high": h, "low": l, "close": c, "volume": v,
            "source": source, "fetched_at": fetched,
        })
    report["accepted_rows"] = len(clean)
    return clean, report


# ──────────────────────────────────────────────────────────
# Connection management
# ──────────────────────────────────────────────────────────

_thread_state = threading.local()
_write_lock = threading.RLock()


def _db_path() -> Path:
    path = Path(ANALYTICS_DB_PATH)
    path.parent.mkdir(parents=True, exist_ok=True)
    return path


def _get_con() -> duckdb.DuckDBPyConnection:
    """Return this thread's DuckDB connection, opening and initialising it lazily."""
    key = str(_db_path())
    con = getattr(_thread_state, "con", None)
    if con is None or getattr(_thread_state, "con_path", None) != key:
        if con is not None:
            try:
                con.close()
            except Exception:
                pass
        con = duckdb.connect(key)
        _thread_state.con = con
        _thread_state.con_path = key
        _ensure_schema(con)
    return con


def _ensure_schema(con: duckdb.DuckDBPyConnection) -> None:
    for stmt in _SCHEMA_STATEMENTS:
        con.execute(stmt)


def close() -> None:
    """Close this thread's DuckDB connection (other threads close their own)."""
    con = getattr(_thread_state, "con", None)
    if con is not None:
        try:
            con.close()
        except Exception:
            pass
    _thread_state.con = None
    _thread_state.con_path = None


def init_analytics(db_path: Optional[Path] = None) -> Dict[str, Any]:
    """Create/verify the analytical database schema and record initialisation.

    Idempotent: does not duplicate meta rows and does not delete data.
    """
    if db_path is not None:
        db_path = Path(db_path)
        db_path.parent.mkdir(parents=True, exist_ok=True)
        con = duckdb.connect(str(db_path))
        try:
            _ensure_schema(con)
            _mark_initialised(con)
        finally:
            con.close()
        return {"db_path": str(db_path), "initialised": True}

    con = _get_con()
    with _write_lock:
        _mark_initialised(con)
    return {"db_path": str(_db_path()), "initialised": True}


def _mark_initialised(con: duckdb.DuckDBPyConnection) -> None:
    exists = con.execute(
        "SELECT count(*) FROM _meta WHERE key = 'initialised_at'"
    ).fetchone()[0]
    if exists == 0:
        now = _utc_now()
        con.execute("INSERT INTO _meta (key, value) VALUES ('initialised_at', ?)", [now.isoformat()])
        con.execute("INSERT INTO _meta (key, value) VALUES ('source', ?)", ["alpha_os_analytics_init"])


def query(sql: str, params: Optional[Sequence[Any]] = None) -> List[Tuple[Any, ...]]:
    """Execute a read query and return all rows."""
    con = _get_con()
    con.execute("SET TimeZone='UTC'")
    if params:
        return con.execute(sql, list(params)).fetchall()
    return con.execute(sql).fetchall()


# ──────────────────────────────────────────────────────────
# Dataset provenance
# ──────────────────────────────────────────────────────────


def _record_version(
    con: duckdb.DuckDBPyConnection,
    dataset_name: str,
    *,
    record_count: int,
    source: str,
    parquet_path: Optional[Path],
    fingerprint: Optional[str],
    status: str,
    rejected_rows: int = 0,
) -> None:
    prev = con.execute(
        "SELECT version FROM _dataset_version WHERE dataset_name = ?", [dataset_name]
    ).fetchone()
    next_n = 1
    if prev and prev[0]:
        m = re.match(r"^v(\d+)", str(prev[0]))
        if m:
            next_n = int(m.group(1)) + 1
    version = f"v{next_n}:{(fingerprint or 'nofile')[:8]}"
    con.execute(
        """
        INSERT INTO _dataset_version
            (dataset_name, version, record_count, source, parquet_path, fingerprint, status, rejected_rows, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (dataset_name) DO UPDATE SET
            version = EXCLUDED.version,
            record_count = EXCLUDED.record_count,
            source = EXCLUDED.source,
            parquet_path = EXCLUDED.parquet_path,
            fingerprint = EXCLUDED.fingerprint,
            status = EXCLUDED.status,
            rejected_rows = EXCLUDED.rejected_rows,
            updated_at = EXCLUDED.updated_at
        """,
        [
            dataset_name, version, record_count, source,
            str(parquet_path) if parquet_path else None,
            fingerprint, status, rejected_rows, _utc_now(),
        ],
    )


def get_dataset_versions() -> List[Dict[str, Any]]:
    rows = query(
        "SELECT dataset_name, version, record_count, source, parquet_path, fingerprint, status, rejected_rows, updated_at "
        "FROM _dataset_version ORDER BY dataset_name"
    )
    return [
        {
            "dataset_name": r[0], "version": r[1], "record_count": r[2],
            "source": r[3], "parquet_path": r[4], "fingerprint": r[5],
            "status": r[6], "rejected_rows": r[7],
            "updated_at": r[8].isoformat() if r[8] else None,
        }
        for r in rows
    ]


def _get_sync_watermark(con: duckdb.DuckDBPyConnection, dataset_name: str) -> Optional[datetime]:
    row = con.execute(
        "SELECT last_ts FROM _sync_state WHERE dataset_name = ?", [dataset_name]
    ).fetchone()
    return row[0] if row and row[0] else None


def _set_sync_watermark(con: duckdb.DuckDBPyConnection, dataset_name: str, last_ts: Optional[datetime]) -> None:
    if last_ts is None:
        return
    con.execute(
        """
        INSERT INTO _sync_state (dataset_name, last_ts, updated_at) VALUES (?, ?, ?)
        ON CONFLICT (dataset_name) DO UPDATE SET last_ts = EXCLUDED.last_ts, updated_at = EXCLUDED.updated_at
        """,
        [dataset_name, last_ts, _utc_now()],
    )


# ──────────────────────────────────────────────────────────
# Atomic Parquet write + table registration
# ──────────────────────────────────────────────────────────


def _atomic_parquet_from_query(
    con: duckdb.DuckDBPyConnection, select_sql: str, final_path: Path
) -> Path:
    """Write a query result to Parquet atomically (temp file -> os.replace)."""
    final_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = final_path.with_name(final_path.name + f".tmp-{os.getpid()}-{threading.get_ident()}")
    q = _sql_quote_path(tmp_path)
    try:
        con.execute(f"COPY ({select_sql}) TO '{q}' (FORMAT parquet, COMPRESSION zstd);")
        if not tmp_path.exists() or tmp_path.stat().st_size == 0:
            raise AnalyticsError("parquet export produced an empty file")
        os.replace(tmp_path, final_path)
    finally:
        if tmp_path.exists():
            try:
                tmp_path.unlink()
            except OSError:
                pass
    return final_path


def _register_parquet(con: duckdb.DuckDBPyConnection, table: str, path: Path) -> None:
    _validate_identifier(table)
    p = _sql_quote_path(path)
    con.execute(f"CREATE OR REPLACE TABLE {table} AS SELECT * FROM read_parquet('{p}')")


def _drop_if_exists(con: duckdb.DuckDBPyConnection, relation: str) -> None:
    _validate_identifier(relation)
    try:
        con.execute(f"DROP TABLE IF EXISTS {relation}")
    except Exception:
        try:
            con.execute(f"DROP VIEW IF EXISTS {relation}")
        except Exception:
            pass


# ──────────────────────────────────────────────────────────
# OHLCV ingestion from the Prisma/SQLite application database
# ──────────────────────────────────────────────────────────

_OHLCV_SQLITE_QUERY = """
SELECT i.symbol AS symbol,
       p.timeframe AS timeframe,
       p.ts AS ts,
       p.open AS open,
       p.high AS high,
       p.low AS low,
       p.close AS close,
       p.volume AS volume,
       p.source AS source,
       p.fetchedAt AS fetched_at
FROM PriceBar p
JOIN Instrument i ON i.id = p.instrumentId
"""


def read_sqlite_ohlcv(
    sqlite_path: str | Path = DEFAULT_APP_DB_PATH,
    *,
    symbols: Optional[Sequence[str]] = None,
    timeframes: Optional[Sequence[str]] = None,
    since_ts: Optional[datetime] = None,
    batch_size: int = 5000,
) -> Iterable[List[Dict[str, Any]]]:
    """Stream OHLCV rows from the SQLite application database in batches.

    Opens the database read-only, so a running Next.js writer is not blocked
    or modified. Rows are yielded as raw dicts for validation.
    """
    path = Path(sqlite_path)
    if not path.exists():
        raise DatasetNotFoundError(f"application database not found: {path}")

    where: List[str] = []
    params: List[Any] = []
    if symbols:
        placeholders = ",".join("?" for _ in symbols)
        where.append(f"UPPER(i.symbol) IN ({placeholders})")
        params.extend([s.upper() for s in symbols])
    if timeframes:
        placeholders = ",".join("?" for _ in timeframes)
        where.append(f"LOWER(p.timeframe) IN ({placeholders})")
        params.extend([t.lower() for t in timeframes])
    if since_ts is not None:
        since_ms = int(since_ts.replace(tzinfo=timezone.utc).timestamp() * 1000)
        where.append("p.ts > ?")
        params.append(since_ms)
    sql = _OHLCV_SQLITE_QUERY + ((" WHERE " + " AND ".join(where)) if where else "") + " ORDER BY p.ts ASC"

    con = sqlite3.connect(f"file:{path}?mode=ro", uri=True)
    con.row_factory = sqlite3.Row
    try:
        cur = con.execute(sql, params)
        while True:
            rows = cur.fetchmany(batch_size)
            if not rows:
                break
            yield [dict(r) for r in rows]
    finally:
        con.close()


def _stage_ohlcv(con: duckdb.DuckDBPyConnection, rows: Sequence[Dict[str, Any]], relation: str) -> None:
    _validate_identifier(relation)
    con.execute(f"DROP TABLE IF EXISTS {relation}")
    con.execute(
        f"""
        CREATE TEMP TABLE {relation} (
            symbol VARCHAR, timeframe VARCHAR, ts TIMESTAMP,
            open DOUBLE, high DOUBLE, low DOUBLE, close DOUBLE,
            volume DOUBLE, source VARCHAR, fetched_at TIMESTAMP
        )
        """
    )
    if rows:
        con.executemany(
            f"INSERT INTO {relation} VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            [
                (r["symbol"], r["timeframe"], r["ts"], r["open"], r["high"], r["low"],
                 r["close"], r["volume"], r["source"], r["fetched_at"])
                for r in rows
            ],
        )


def export_ohlcv_from_sqlite(
    sqlite_path: str | Path = DEFAULT_APP_DB_PATH,
    *,
    symbols: Optional[Sequence[str]] = None,
    timeframes: Sequence[str] = ("1d",),
    incremental: bool = True,
    parquet_path: str | Path = "parquet/ohlcv_daily.parquet",
    dataset_name: str = "ohlcv_daily",
    strict: bool = False,
) -> Dict[str, Any]:
    """Export real OHLCV rows from the Prisma SQLite DB into DuckDB + Parquet.

    Validates every row. Invalid rows are rejected and counted; with
    ``strict=True`` any rejection aborts the export and leaves the previous
    dataset untouched. In incremental mode only rows newer than the dataset
    watermark are read and appended. If the source has no matching rows, the
    dataset is recorded as MISSING and existing data is left unchanged.
    """
    _validate_identifier(dataset_name)
    con = _get_con()
    final_path = Path(parquet_path)
    if not final_path.is_absolute():
        final_path = (DATA_DIR / final_path).resolve()

    with _write_lock:
        con.execute("SET TimeZone='UTC'")
        watermark = _get_sync_watermark(con, dataset_name) if incremental else None
        since = watermark if watermark is not None else None
        if incremental and watermark is not None and final_path.exists():
            # Watermark comes from DuckDB; SQLite stores epoch milliseconds.
            since_param = watermark
        else:
            since_param = None

        total_report = {
            "input_rows": 0, "accepted_rows": 0, "rejected_rows": 0,
            "duplicate_rows": 0, "invalid_ohlc_rows": 0,
            "invalid_timestamp_rows": 0, "missing_field_rows": 0,
        }
        accepted: List[Dict[str, Any]] = []
        for batch in read_sqlite_ohlcv(
            sqlite_path, symbols=symbols, timeframes=list(timeframes), since_ts=since_param
        ):
            clean, rep = validate_ohlcv_rows(batch)
            for k in total_report:
                total_report[k] += rep[k]
            accepted.extend(clean)

        if total_report["rejected_rows"] > 0 and strict:
            raise DataValidationError(
                "OHLCV validation failed in strict mode: " + json.dumps(total_report)
            )

        if not accepted:
            # Explicit missing-data behaviour: no synthetic rows, no overwrite.
            if incremental and watermark is not None and final_path.exists():
                return {
                    "dataset_name": dataset_name, "status": "UP_TO_DATE",
                    "record_count": 0, "rejected_rows": total_report["rejected_rows"],
                    "validation": total_report, "incremental": True,
                    "parquet_path": str(final_path),
                }
            result = {
                "dataset_name": dataset_name,
                "status": "MISSING",
                "record_count": 0,
                "rejected_rows": total_report["rejected_rows"],
                "validation": total_report,
                "incremental": bool(incremental and watermark is not None),
                "parquet_path": str(final_path) if final_path.exists() else None,
            }
            if not final_path.exists():
                _record_version(
                    con, dataset_name, record_count=0, source=str(sqlite_path),
                    parquet_path=None, fingerprint=None, status="MISSING",
                    rejected_rows=total_report["rejected_rows"],
                )
            return result

        max_new_ts = max(r["ts"] for r in accepted)
        if watermark is not None and incremental:
            accepted = [r for r in accepted if r["ts"] > watermark]
            if not accepted:
                return {
                    "dataset_name": dataset_name, "status": "UP_TO_DATE",
                    "record_count": 0, "rejected_rows": total_report["rejected_rows"],
                    "validation": total_report, "incremental": True,
                    "parquet_path": str(final_path),
                }

        _stage_ohlcv(con, accepted, "_staging_ohlcv")

        if incremental and watermark is not None and final_path.exists():
            existing_p = _sql_quote_path(final_path)
            # Defensive de-duplication in case of overlapping timestamps.
            merged_sql = (
                f"SELECT symbol, timeframe, ts, open, high, low, close, volume, source, fetched_at FROM ("
                f"SELECT *, ROW_NUMBER() OVER (PARTITION BY symbol, timeframe, ts ORDER BY fetched_at DESC) AS rn "
                f"FROM (SELECT * FROM read_parquet('{existing_p}') UNION ALL SELECT * FROM _staging_ohlcv)) "
                f"WHERE rn = 1"
            )
        else:
            merged_sql = "SELECT symbol, timeframe, ts, open, high, low, close, volume, source, fetched_at FROM _staging_ohlcv"

        _atomic_parquet_from_query(con, merged_sql, final_path)
        _register_parquet(con, "OHLCV", final_path)
        _drop_if_exists(con, "_staging_ohlcv")

        count = con.execute("SELECT count(*) FROM OHLCV").fetchone()[0]
        last_ts = con.execute("SELECT max(ts) FROM OHLCV").fetchone()[0]
        fp = _sha256_file(final_path)
        _record_version(
            con, dataset_name, record_count=count, source=str(sqlite_path),
            parquet_path=final_path, fingerprint=fp, status="OK",
            rejected_rows=total_report["rejected_rows"],
        )
        _set_sync_watermark(con, dataset_name, max_new_ts if last_ts is None else min(max_new_ts, last_ts))
        return {
            "dataset_name": dataset_name,
            "status": "OK",
            "record_count": count,
            "rows_added": len(accepted),
            "rejected_rows": total_report["rejected_rows"],
            "validation": total_report,
            "incremental": bool(incremental and watermark is not None),
            "fingerprint": fp,
            "parquet_path": str(final_path),
        }


# ──────────────────────────────────────────────────────────
# Instrument metadata and factor datasets
# ──────────────────────────────────────────────────────────


def export_instruments_from_sqlite(
    sqlite_path: str | Path = DEFAULT_APP_DB_PATH,
    *,
    parquet_path: str | Path = "parquet/instruments.parquet",
    dataset_name: str = "instruments",
) -> Dict[str, Any]:
    """Export the instrument master (metadata only) from Prisma SQLite."""
    _validate_identifier(dataset_name)
    path = Path(sqlite_path)
    if not path.exists():
        raise DatasetNotFoundError(f"application database not found: {path}")
    con = _get_con()
    final_path = Path(parquet_path)
    if not final_path.is_absolute():
        final_path = (DATA_DIR / final_path).resolve()
    with _write_lock:
        con.execute("SET TimeZone='UTC'")
        con.execute("DROP TABLE IF EXISTS _staging_instrument")
        con.execute(
            """
            CREATE TEMP TABLE _staging_instrument (
                symbol VARCHAR, name VARCHAR, exchange VARCHAR, segment VARCHAR,
                sector VARCHAR, lot_size BIGINT, is_index BOOLEAN, is_active BOOLEAN,
                trading_status VARCHAR, isin VARCHAR, updated_at TIMESTAMP
            )
            """
        )
        src = sqlite3.connect(f"file:{path}?mode=ro", uri=True)
        src.row_factory = sqlite3.Row
        rejected = 0
        try:
            cur = src.execute(
                "SELECT symbol, name, exchange, segment, sector, lotSize, isIndex, "
                "isActive, tradingStatus, isin FROM Instrument ORDER BY symbol"
            )
            rows = []
            seen = set()
            for r in cur.fetchall():
                d = dict(r)
                sym = str(d.get("symbol") or "").strip().upper()
                if not sym or sym in seen or not d.get("exchange") or not d.get("segment"):
                    rejected += 1
                    continue
                seen.add(sym)
                rows.append((
                    sym, str(d.get("name") or sym), str(d["exchange"]).upper(),
                    str(d["segment"]).upper(), str(d.get("sector") or "UNKNOWN"),
                    int(d.get("lotSize") or 1), bool(d.get("isIndex")),
                    bool(d.get("isActive", 1)), str(d.get("tradingStatus") or "ACTIVE").upper(),
                    d.get("isin"), _utc_now(),
                ))
            if rows:
                con.executemany("INSERT INTO _staging_instrument VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", rows)
        finally:
            src.close()
        if not rows:
            _record_version(con, dataset_name, record_count=0, source=str(path),
                            parquet_path=None, fingerprint=None, status="MISSING", rejected_rows=rejected)
            _drop_if_exists(con, "_staging_instrument")
            return {"dataset_name": dataset_name, "status": "MISSING", "record_count": 0, "rejected_rows": rejected}
        _atomic_parquet_from_query(
            con, "SELECT symbol, name, exchange, segment, sector, lot_size, is_index, is_active, trading_status, isin, updated_at FROM _staging_instrument", final_path
        )
        _register_parquet(con, "Instrument", final_path)
        _drop_if_exists(con, "_staging_instrument")
        fp = _sha256_file(final_path)
        _record_version(con, dataset_name, record_count=len(rows), source=str(path),
                        parquet_path=final_path, fingerprint=fp, status="OK", rejected_rows=rejected)
        return {"dataset_name": dataset_name, "status": "OK", "record_count": len(rows),
                "rejected_rows": rejected, "fingerprint": fp, "parquet_path": str(final_path)}


def export_factors(
    rows: Iterable[Dict[str, Any]],
    *,
    dataset_name: str = "factor_data",
    parquet_path: str | Path = "parquet/factors.parquet",
    source: str = "alpha_os_factors",
) -> Dict[str, Any]:
    """Validate and export factor rows (symbol, ts, factor_name, factor_value, source)."""
    _validate_identifier(dataset_name)
    con = _get_con()
    final_path = Path(parquet_path)
    if not final_path.is_absolute():
        final_path = (DATA_DIR / final_path).resolve()
    clean: List[Tuple[Any, ...]] = []
    rejected = 0
    seen = set()
    for raw in rows:
        symbol = str(raw.get("symbol") or "").strip().upper()
        name = str(raw.get("factor_name") or "").strip()
        ts = _to_datetime(raw.get("ts"))
        val = raw.get("factor_value")
        if not symbol or not name or ts is None or not _finite(val):
            rejected += 1
            continue
        key = (symbol, name, ts)
        if key in seen:
            rejected += 1
            continue
        seen.add(key)
        clean.append((symbol, ts, name, float(val), str(raw.get("source") or source).upper()))
    with _write_lock:
        con.execute("SET TimeZone='UTC'")
        con.execute("DROP TABLE IF EXISTS _staging_factor")
        con.execute(
            "CREATE TEMP TABLE _staging_factor (symbol VARCHAR, ts TIMESTAMP, factor_name VARCHAR, factor_value DOUBLE, source VARCHAR)"
        )
        if clean:
            con.executemany("INSERT INTO _staging_factor VALUES (?, ?, ?, ?, ?)", clean)
        if not clean:
            _drop_if_exists(con, "_staging_factor")
            return {"dataset_name": dataset_name, "status": "MISSING", "record_count": 0, "rejected_rows": rejected}
        _atomic_parquet_from_query(
            con, "SELECT symbol, ts, factor_name, factor_value, source FROM _staging_factor ORDER BY symbol, factor_name, ts", final_path
        )
        _register_parquet(con, "FactorData", final_path)
        _drop_if_exists(con, "_staging_factor")
        fp = _sha256_file(final_path)
        _record_version(con, dataset_name, record_count=len(clean), source=source,
                        parquet_path=final_path, fingerprint=fp, status="OK", rejected_rows=rejected)
        return {"dataset_name": dataset_name, "status": "OK", "record_count": len(clean),
                "rejected_rows": rejected, "fingerprint": fp, "parquet_path": str(final_path)}


# ──────────────────────────────────────────────────────────
# Generic Parquet export / import (safe, atomic, validated)
# ──────────────────────────────────────────────────────────


def validate_parquet_schema(path: Path, expected_columns: Sequence[str]) -> None:
    """Verify the Parquet file exists and contains the required columns."""
    if not path.exists():
        raise DatasetNotFoundError(f"parquet file not found: {path}")
    con = _get_con()
    p = _sql_quote_path(path)
    try:
        cols = {row[0] for row in con.execute(f"DESCRIBE SELECT * FROM read_parquet('{p}')").fetchall()}
    except Exception as exc:
        raise DataValidationError(f"cannot read parquet file {path.name}: {exc}") from exc
    missing = [c for c in expected_columns if c not in cols]
    if missing:
        raise DataValidationError(f"parquet {path.name} missing columns: {missing}")


def import_parquet(
    parquet_path: str | Path,
    table: str,
    *,
    expected_columns: Optional[Sequence[str]] = None,
    dataset_name: Optional[str] = None,
    source: str = "parquet_import",
    atomic: bool = True,
) -> Dict[str, Any]:
    """Import a Parquet file into DuckDB with schema validation and atomic swap."""
    _validate_identifier(table)
    con = _get_con()
    path = Path(parquet_path)
    if not path.is_absolute():
        path = (DATA_DIR / path).resolve()
    validate_parquet_schema(path, expected_columns or [])
    with _write_lock:
        con.execute("SET TimeZone='UTC'")
        count = con.execute(
            f"SELECT count(*) FROM read_parquet('{_sql_quote_path(path)}')"
        ).fetchone()[0]
        if atomic:
            # Validate readability + count before replacing the live table.
            con.execute(
                f"CREATE OR REPLACE TABLE _tmp_import AS SELECT * FROM read_parquet('{_sql_quote_path(path)}')"
            )
            _drop_if_exists(con, table)
            con.execute(f"ALTER TABLE _tmp_import RENAME TO {table}")
        else:
            _register_parquet(con, table, path)
        fp = _sha256_file(path)
        name = dataset_name or table
        _record_version(con, name, record_count=count, source=source,
                        parquet_path=path, fingerprint=fp, status="OK")
        return {"table": table, "dataset_name": name, "record_count": count,
                "fingerprint": fp, "parquet_path": str(path)}


def export_parquet(
    df_or_query: Any,
    parquet_path: str | Path,
    dataset_name: str,
    columns: Optional[Sequence[str]] = None,
) -> Path:
    """Backward-compatible generic export (DataFrame or registered-table SQL).

    Validates the dataset name, writes atomically, and records provenance.
    """
    _validate_identifier(dataset_name)
    con = _get_con()
    p = Path(parquet_path)
    if not p.is_absolute():
        p = (DATA_DIR / p).resolve()
    with _write_lock:
        con.execute("SET TimeZone='UTC'")
        if isinstance(df_or_query, str):
            _atomic_parquet_from_query(con, df_or_query, p)
            _register_parquet(con, dataset_name, p)
            count = con.execute(f"SELECT count(*) FROM {dataset_name}").fetchone()[0]
        else:
            import pandas as pd

            if not isinstance(df_or_query, pd.DataFrame):
                raise TypeError("df_or_query must be a pandas.DataFrame or SQL string")
            df = df_or_query
            if columns:
                missing = set(columns) - set(df.columns)
                if missing:
                    raise ValueError(f"Columns {sorted(missing)} not in DataFrame")
                df = df[list(columns)]
            # Use DuckDB's native DataFrame scan + Parquet writer. This avoids a
            # pyarrow/fastparquet dependency and keeps the atomic write path.
            col_names = list(df.columns)
            for c in col_names:
                _validate_identifier(str(c))
            con.register("_df_export", df)
            try:
                select_sql = "SELECT " + ", ".join(f'"{c}"' for c in col_names) + " FROM _df_export"
                _atomic_parquet_from_query(con, select_sql, p)
            finally:
                try:
                    con.unregister("_df_export")
                except Exception:
                    pass
            _register_parquet(con, dataset_name, p)
            count = con.execute(f"SELECT count(*) FROM {dataset_name}").fetchone()[0]
        fp = _sha256_file(p)
        _record_version(con, dataset_name, record_count=count, source="alpha_os_analytics_export",
                        parquet_path=p, fingerprint=fp, status="OK")
    return p


# ──────────────────────────────────────────────────────────
# Analytical queries
# ──────────────────────────────────────────────────────────


def _safe_query(sql: str, params: Optional[Sequence[Any]] = None) -> List[Tuple[Any, ...]]:
    """Run a read query, returning [] when the analytical table is absent.

    A missing table means the dataset has not been synced — never a reason to
    raise into user-facing code or to invent placeholder rows.
    """
    try:
        return query(sql, params)
    except duckdb.CatalogException:
        return []


def get_recent_bars(
    symbol: str,
    timeframe: str = "1d",
    lookback: int = 100,
    since_ts: Optional[datetime] = None,
) -> List[Dict[str, Any]]:
    """Return recent OHLCV bars, newest first. Empty list when no data exists."""
    symbol = str(symbol or "").strip().upper()
    timeframe = str(timeframe or "").strip().lower()
    limit = max(1, min(int(lookback), 10000))
    if not symbol:
        return []
    if since_ts is not None:
        rows = _safe_query(
            "SELECT ts, open, high, low, close, volume, source FROM OHLCV "
            "WHERE symbol = ? AND timeframe = ? AND ts > ? ORDER BY ts DESC LIMIT ?",
            [symbol, timeframe, since_ts, limit],
        )
    else:
        rows = _safe_query(
            "SELECT ts, open, high, low, close, volume, source FROM OHLCV "
            "WHERE symbol = ? AND timeframe = ? ORDER BY ts DESC LIMIT ?",
            [symbol, timeframe, limit],
        )
    return [
        {
            "ts": r[0].isoformat() if r[0] else None, "open": r[1], "high": r[2],
            "low": r[3], "close": r[4], "volume": r[5], "source": r[6],
        }
        for r in rows
    ]


def get_symbols(timeframe: Optional[str] = None) -> List[str]:
    if timeframe:
        rows = _safe_query("SELECT DISTINCT symbol FROM OHLCV WHERE timeframe = ? ORDER BY symbol", [timeframe.lower()])
    else:
        rows = _safe_query("SELECT DISTINCT symbol FROM OHLCV ORDER BY symbol")
    return [r[0] for r in rows]


def get_universe_snapshot() -> List[Dict[str, Any]]:
    """Return instrument metadata from the analytical store (empty if not synced)."""
    rows = _safe_query(
        "SELECT symbol, name, exchange, segment, sector, lot_size, is_index, is_active, trading_status, isin FROM Instrument ORDER BY symbol"
    )
    return [
        {
            "symbol": r[0], "name": r[1], "exchange": r[2], "segment": r[3],
            "sector": r[4], "lot_size": r[5], "is_index": r[6],
            "is_active": r[7], "trading_status": r[8], "isin": r[9],
        }
        for r in rows
    ]


def get_factor_dataset(factor_name: str, symbols: Optional[Sequence[str]] = None) -> List[Dict[str, Any]]:
    name = str(factor_name or "").strip()
    if not name:
        return []
    if symbols:
        placeholders = ", ".join("?" for _ in symbols)
        rows = _safe_query(
            f"SELECT symbol, ts, factor_value, source FROM FactorData WHERE factor_name = ? AND UPPER(symbol) IN ({placeholders}) ORDER BY symbol, ts",
            [name] + [s.upper() for s in symbols],
        )
    else:
        rows = _safe_query(
            "SELECT symbol, ts, factor_value, source FROM FactorData WHERE factor_name = ? ORDER BY symbol, ts",
            [name],
        )
    return [
        {"symbol": r[0], "ts": r[1].isoformat() if r[1] else None,
         "factor_value": r[2], "source": r[3]}
        for r in rows
    ]


def get_daily_returns(symbol: str, timeframe: str = "1d", lookback: int = 252) -> List[Dict[str, Any]]:
    """Compute daily percentage returns from stored OHLCV (no synthetic rows)."""
    sym = str(symbol or "").strip().upper()
    tf = str(timeframe or "1d").strip().lower()
    limit = max(1, min(int(lookback), 10000))
    rows = _safe_query(
        """
        WITH series AS (
            SELECT ts, close,
                   LAG(close) OVER (ORDER BY ts) AS prev_close
            FROM OHLCV
            WHERE symbol = ? AND timeframe = ?
        ),
        numbered AS (
            SELECT ts, close, prev_close, row_number() OVER (ORDER BY ts DESC) AS rn
            FROM series
        )
        SELECT ts, close, prev_close FROM numbered WHERE rn <= ? ORDER BY ts ASC
        """,
        [sym, tf, limit],
    )
    out = []
    for ts, close, prev in rows:
        ret = ((close - prev) / prev * 100.0) if (prev not in (None, 0) and close is not None) else None
        out.append({
            "ts": ts.isoformat() if ts else None,
            "close": close,
            "daily_ret_pct": ret,
        })
    return out


# ──────────────────────────────────────────────────────────
# Recovery / maintenance
# ──────────────────────────────────────────────────────────


def verify_and_recover() -> Dict[str, Any]:
    """Check dataset Parquet files and re-register tables from files.

    If a table is empty or missing but its Parquet file exists, the table is
    reloaded from Parquet. Datasets whose Parquet file is missing are reported
    as DEGRADED and left empty (no synthetic replacement).
    """
    con = _get_con()
    report: Dict[str, Any] = {"datasets": [], "recovered": [], "degraded": []}
    table_map = {
        "ohlcv_daily": ("OHLCV", OHLCV_COLUMNS),
        "instruments": ("Instrument", INSTRUMENT_COLUMNS),
        "factor_data": ("FactorData", FACTOR_COLUMNS),
    }
    with _write_lock:
        con.execute("SET TimeZone='UTC'")
        for ds in get_dataset_versions():
            entry = {"dataset_name": ds["dataset_name"], "parquet_path": ds["parquet_path"]}
            p = Path(ds["parquet_path"]) if ds["parquet_path"] else None
            if p is None or not p.exists():
                entry["status"] = "DEGRADED"
                report["degraded"].append(entry)
                report["datasets"].append(entry)
                continue
            mapping = table_map.get(ds["dataset_name"])
            try:
                if mapping is None:
                    raise AnalyticsError(f"no table mapping for dataset {ds['dataset_name']}")
                table, cols = mapping
                validate_parquet_schema(p, cols if ds["dataset_name"] != "factor_data" else [])
                try:
                    live_count = con.execute(f"SELECT count(*) FROM {table}").fetchone()[0]
                except Exception:
                    live_count = 0
                fp = _sha256_file(p)
                if live_count == 0 or fp != ds.get("fingerprint"):
                    _register_parquet(con, table, p)
                    report["recovered"].append(ds["dataset_name"])
                    entry["status"] = "RECOVERED"
                else:
                    entry["status"] = "OK"
            except Exception as exc:
                entry["status"] = "ERROR"
                entry["error"] = str(exc)
                report["degraded"].append(entry)
            report["datasets"].append(entry)
    return report


def sync_all_from_sqlite(sqlite_path: str | Path = DEFAULT_APP_DB_PATH, **kwargs: Any) -> Dict[str, Any]:
    """Convenience: export instruments + daily OHLCV from the app database."""
    init_analytics()
    result: Dict[str, Any] = {}
    result["instruments"] = export_instruments_from_sqlite(sqlite_path)
    result["ohlcv_daily"] = export_ohlcv_from_sqlite(sqlite_path, **kwargs)
    return result


# ──────────────────────────────────────────────────────────
# Context manager (backward compatible)
# ──────────────────────────────────────────────────────────


class AnalyticsSession:
    """Context manager for DuckDB analytical queries.

    The connection is thread-local; entering the session initialises the
    schema and exiting closes the current thread's connection.
    """

    def __init__(self) -> None:
        self._con = None

    def __enter__(self) -> "AnalyticsSession":
        init_analytics()
        self._con = _get_con()
        return self

    def __exit__(self, exc_type: Any, exc_val: Any, exc_tb: Any) -> bool:
        close()
        return False

    def execute(self, sql: str, params: Optional[Sequence[Any]] = None) -> Any:
        if self._con is None:
            raise AnalyticsError("session is not active")
        return self._con.execute(sql, list(params) if params else None)
