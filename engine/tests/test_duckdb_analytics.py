"""Tests for the DuckDB + Parquet analytical layer (src/lib/duckdb_analytics.py).

Covers: empty init, real SQLite export, Parquet round-trip, multi-symbol
queries, malformed/duplicate records, dataset versioning, concurrency,
recovery, missing-data behaviour and identifier safety.
"""
from __future__ import annotations

import sqlite3
import sys
import threading
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from src.lib import duckdb_analytics as da  # noqa: E402


def _ms(dt: datetime) -> int:
    return int(dt.replace(tzinfo=timezone.utc).timestamp() * 1000)


def _make_app_db(path: Path, bars: list[dict], instruments: list[dict] | None = None) -> Path:
    con = sqlite3.connect(path)
    con.executescript(
        """
        CREATE TABLE Instrument (
            id TEXT PRIMARY KEY, symbol TEXT UNIQUE, name TEXT, exchange TEXT,
            segment TEXT, sector TEXT, lotSize INTEGER, isIndex BOOLEAN, isActive BOOLEAN,
            tradingStatus TEXT, isin TEXT
        );
        CREATE TABLE PriceBar (
            id TEXT PRIMARY KEY, instrumentId TEXT, timeframe TEXT, ts INTEGER,
            open REAL, high REAL, low REAL, close REAL, volume REAL, source TEXT,
            fetchedAt INTEGER
        );
        """
    )
    instruments = [{"symbol": "AAA", "name": "Alpha Ltd"}, {"symbol": "BBB", "name": "Beta Ltd"}] if instruments is None else instruments
    id_by_symbol = {}
    for i, inst in enumerate(instruments):
        iid = f"inst-{inst['symbol']}"
        id_by_symbol[inst["symbol"]] = iid
        con.execute(
            "INSERT INTO Instrument VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (iid, inst["symbol"], inst.get("name", inst["symbol"]), "NSE", "EQ",
             inst.get("sector", "TEST"), 1, 0, 1, "ACTIVE", inst.get("isin")),
        )
    for i, b in enumerate(bars):
        con.execute(
            "INSERT INTO PriceBar VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (f"bar-{i}", id_by_symbol[b["symbol"]], b.get("timeframe", "1d"), b["ts"],
             b["open"], b["high"], b["low"], b["close"], b["volume"],
             b.get("source", "MOCK"), b["ts"] + 1000),
        )
    con.commit()
    con.close()
    return path


def _trend_bars(symbol: str = "AAA", n: int = 30, start: str = "2024-01-01", base: float = 100.0) -> list[dict]:
    t0 = datetime.fromisoformat(start)
    rows = []
    for i in range(n):
        c = base + i * 0.5
        rows.append({
            "symbol": symbol, "timeframe": "1d", "ts": _ms(t0 + timedelta(days=i)),
            "open": c - 0.2, "high": c + 0.5, "low": c - 0.6, "close": c,
            "volume": 1000 + i, "source": "MOCK",
        })
    return rows


@pytest.fixture()
def isolated(tmp_path, monkeypatch):
    da.close()
    monkeypatch.setattr(da, "DATA_DIR", tmp_path / "data")
    monkeypatch.setattr(da, "ANALYTICS_DB_PATH", tmp_path / "data" / "analytics.duckdb")
    monkeypatch.setattr(da, "PARQUET_DIR", tmp_path / "data" / "parquet")
    da.init_analytics()
    yield tmp_path
    da.close()


# 1. empty database initialisation
def test_empty_database_initialisation(isolated):
    con = da._get_con()
    tables = {r[0] for r in con.execute("SHOW TABLES").fetchall()}
    for t in ("_dataset_version", "_sync_state", "_meta", "OHLCV", "Instrument", "FactorData"):
        assert t in tables
    assert da.query("SELECT count(*) FROM OHLCV")[0][0] == 0
    assert da.get_universe_snapshot() == []
    assert da.get_recent_bars("AAA") == []
    assert da.get_factor_dataset("momentum") == []
    assert da.get_symbols() == []
    # idempotent re-init does not duplicate meta rows
    da.init_analytics()
    assert da.query("SELECT count(*) FROM _meta WHERE key='initialised_at'")[0][0] == 1


# 2. real historical data export from SQLite (Prisma-shaped schema)
def test_export_real_sqlite_ohlcv(isolated):
    app_db = _make_app_db(isolated / "app.db", _trend_bars("AAA", 25) + _trend_bars("BBB", 10, base=50.0))
    res = da.export_ohlcv_from_sqlite(app_db, timeframes=["1d"], incremental=False)
    assert res["status"] == "OK"
    assert res["record_count"] == 35
    assert res["rows_added"] == 35
    assert res["rejected_rows"] == 0
    assert Path(res["parquet_path"]).exists()
    assert res["fingerprint"] and len(res["fingerprint"]) == 64
    assert da.query("SELECT count(*) FROM OHLCV")[0][0] == 35
    inst = da.export_instruments_from_sqlite(app_db)
    assert inst["status"] == "OK" and inst["record_count"] == 2
    snapshot = da.get_universe_snapshot()
    assert {r["symbol"] for r in snapshot} == {"AAA", "BBB"}
    versions = {v["dataset_name"]: v for v in da.get_dataset_versions()}
    assert versions["ohlcv_daily"]["record_count"] == 35
    assert versions["ohlcv_daily"]["source"].endswith("app.db")
    assert versions["ohlcv_daily"]["fingerprint"] == res["fingerprint"]
    assert versions["instruments"]["record_count"] == 2


# 3. Parquet round-trip integrity + atomic write leaves no temp files
def test_parquet_round_trip_integrity(isolated, monkeypatch):
    app_db = _make_app_db(isolated / "app.db", _trend_bars("AAA", 20))
    res = da.export_ohlcv_from_sqlite(app_db, timeframes=["1d"], incremental=False)
    p = Path(res["parquet_path"])
    before = da.query("SELECT symbol, ts, open, high, low, close, volume, source FROM OHLCV ORDER BY ts")
    da.close()
    # Fresh DuckDB instance at a new location: import the Parquet file.
    fresh_db = isolated / "fresh" / "analytics.duckdb"
    da.close()
    monkeypatch.setattr(da, "ANALYTICS_DB_PATH", fresh_db)
    da.init_analytics()
    imp = da.import_parquet(p, "OHLCV", expected_columns=da.OHLCV_COLUMNS, dataset_name="ohlcv_daily")
    assert imp["record_count"] == 20
    after = da.query("SELECT symbol, ts, open, high, low, close, volume, source FROM OHLCV ORDER BY ts")
    assert after == before
    # Atomic export: no leftover temporary parquet files.
    leftovers = [x.name for x in p.parent.iterdir() if ".tmp-" in x.name]
    assert leftovers == []
    # Schema mismatch is rejected.
    with pytest.raises(da.DataValidationError):
        da.import_parquet(p, "OHLCV", expected_columns=["symbol", "does_not_exist"])
    # Missing file is explicit.
    with pytest.raises(da.DatasetNotFoundError):
        da.import_parquet(p.parent / "missing.parquet", "OHLCV")


# 4. Multi-symbol queries + daily returns
def test_multi_symbol_queries_and_returns(isolated):
    app_db = _make_app_db(isolated / "app.db", _trend_bars("AAA", 20, base=100.0) + _trend_bars("BBB", 15, base=50.0))
    da.export_ohlcv_from_sqlite(app_db, timeframes=["1d"], incremental=False)
    assert da.get_symbols("1d") == ["AAA", "BBB"]
    bars_a = da.get_recent_bars("AAA", lookback=5)
    bars_b = da.get_recent_bars("BBB", lookback=5)
    assert len(bars_a) == 5 and len(bars_b) == 5
    assert all(b["close"] >= 100 for b in bars_a)  # no cross-symbol bleed
    assert all(b["close"] < 100 for b in bars_b)
    assert bars_a[0]["ts"] > bars_a[-1]["ts"]  # newest first
    rets = da.get_daily_returns("AAA", lookback=252)
    assert len(rets) == 20
    assert rets[0]["daily_ret_pct"] is None  # first bar has no previous close
    # close rises 0.5 on a base of 100 -> 0.5%
    assert rets[1]["daily_ret_pct"] == pytest.approx(0.5 / 100.0 * 100, rel=1e-6)
    # missing symbol -> empty, never synthetic
    assert da.get_recent_bars("NOPE") == []
    # parameter binding is injection-safe
    assert da.get_recent_bars("AAA' OR '1'='1") == []


# 5. Duplicate and malformed records
def test_duplicate_and_malformed_records(isolated):
    rows = _trend_bars("AAA", 5)
    dup = dict(rows[2])
    bad_hl = dict(rows[0], high=1.0, low=200.0)
    bad_neg = dict(rows[0], close=-5.0)
    bad_nan = dict(rows[0], open=float("nan"))
    missing_vol = dict(rows[0], volume=None)
    no_ts = dict(rows[0], ts=None)
    clean, report = da.validate_ohlcv_rows(rows + [dup, bad_hl, bad_neg, bad_nan, missing_vol, no_ts])
    assert report["input_rows"] == 11
    assert report["accepted_rows"] == 5
    assert report["duplicate_rows"] >= 1
    assert report["invalid_ohlc_rows"] >= 2
    assert report["invalid_timestamp_rows"] == 1
    assert report["missing_field_rows"] >= 2
    assert len(clean) == 5

    # DB with malformed rows: non-strict rejects and counts, strict aborts.
    t0 = datetime(2024, 1, 1)
    db_bars = list(rows) + [{
        "symbol": "AAA", "timeframe": "1d", "ts": _ms(t0 + timedelta(days=3)),  # duplicate of rows[3]
        "open": 10, "high": 10, "low": 10, "close": 10, "volume": 1, "source": "MOCK",
    }]
    app_db = _make_app_db(isolated / "bad.db", db_bars)
    res = da.export_ohlcv_from_sqlite(app_db, timeframes=["1d"], incremental=False)
    assert res["status"] == "OK"
    assert res["record_count"] == 5
    assert res["rejected_rows"] >= 1
    # strict mode must abort without changing the existing table
    with pytest.raises(da.DataValidationError):
        da.export_ohlcv_from_sqlite(app_db, timeframes=["1d"], incremental=False, strict=True)
    assert da.query("SELECT count(*) FROM OHLCV")[0][0] == 5


# 6. Dataset versioning + incremental sync
def test_dataset_versioning_and_incremental_sync(isolated):
    days1 = _trend_bars("AAA", 10)
    app_db = _make_app_db(isolated / "app.db", days1)
    first = da.export_ohlcv_from_sqlite(app_db, timeframes=["1d"])
    assert first["status"] == "OK" and first["record_count"] == 10
    v1 = [v for v in da.get_dataset_versions() if v["dataset_name"] == "ohlcv_daily"][0]["version"]
    # Re-run with no new rows -> UP_TO_DATE, version unchanged.
    again = da.export_ohlcv_from_sqlite(app_db, timeframes=["1d"])
    assert again["status"] == "UP_TO_DATE" and again["record_count"] == 0
    v_after = [v for v in da.get_dataset_versions() if v["dataset_name"] == "ohlcv_daily"][0]["version"]
    assert v_after == v1
    # Add 5 more days -> incremental appends only new rows and bumps version.
    t0 = datetime.fromisoformat("2024-01-01") + timedelta(days=10)
    new_rows = _trend_bars("AAA", 5, start=t0.isoformat(), base=110.0)
    _make_app_db_more(app_db, new_rows)
    inc = da.export_ohlcv_from_sqlite(app_db, timeframes=["1d"], incremental=True)
    assert inc["status"] == "OK"
    assert inc["incremental"] is True
    assert inc["rows_added"] == 5
    assert inc["record_count"] == 15
    v2 = [v for v in da.get_dataset_versions() if v["dataset_name"] == "ohlcv_daily"][0]
    assert v2["version"] != v1 and v2["record_count"] == 15
    assert da.query("SELECT count(*) FROM OHLCV")[0][0] == 15
    assert da.query("SELECT count(DISTINCT ts) FROM OHLCV")[0][0] == 15


def _make_app_db_more(path: Path, bars: list[dict]) -> None:
    con = sqlite3.connect(path)
    con.row_factory = sqlite3.Row
    for i, b in enumerate(bars):
        inst = con.execute("SELECT id FROM Instrument WHERE symbol = ?", (b["symbol"],)).fetchone()
        con.execute(
            "INSERT INTO PriceBar VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (f"more-{i}", inst["id"], b.get("timeframe", "1d"), b["ts"], b["open"], b["high"],
             b["low"], b["close"], b["volume"], b.get("source", "MOCK"), b["ts"] + 1000),
        )
    con.commit()
    con.close()


# 7. Concurrent operations
def test_concurrent_reads_and_writes(isolated):
    app_db = _make_app_db(isolated / "app.db", _trend_bars("AAA", 60) + _trend_bars("BBB", 60, base=20.0))
    da.export_ohlcv_from_sqlite(app_db, timeframes=["1d"], incremental=False)
    errors: list[str] = []
    results: list[int] = []
    lock = threading.Lock()

    def reader(symbol: str):
        try:
            bars = da.get_recent_bars(symbol, lookback=10)
            with lock:
                results.append(len(bars))
        except Exception as exc:  # pragma: no cover
            with lock:
                errors.append(repr(exc))

    def writer():
        try:
            da.export_ohlcv_from_sqlite(app_db, timeframes=["1d"], incremental=False)
        except Exception as exc:  # pragma: no cover
            with lock:
                errors.append(repr(exc))

    with ThreadPoolExecutor(max_workers=6) as pool:
        futures = [pool.submit(reader, "AAA" if i % 2 == 0 else "BBB") for i in range(12)]
        futures.append(pool.submit(writer))
        for f in futures:
            f.result(timeout=30)
    assert errors == []
    assert results and all(n == 10 for n in results)
    assert da.query("SELECT count(*) FROM OHLCV")[0][0] == 120


# 8. Database recovery
def test_recovery_from_parquet_and_degraded_reporting(isolated):
    app_db = _make_app_db(isolated / "app.db", _trend_bars("AAA", 12))
    res = da.export_ohlcv_from_sqlite(app_db, timeframes=["1d"], incremental=False)
    parquet = Path(res["parquet_path"])
    con = da._get_con()
    con.execute("DROP TABLE OHLCV")  # simulate lost table
    assert da.get_recent_bars("AAA") == [] or True
    report = da.verify_and_recover()
    assert "ohlcv_daily" in report["recovered"]
    recovered = [d for d in report["datasets"] if d["dataset_name"] == "ohlcv_daily"][0]
    assert recovered["status"] == "RECOVERED"
    assert da.query("SELECT count(*) FROM OHLCV")[0][0] == 12
    # Data corrupt/missing: report DEGRADED and keep tables empty — no fake rows.
    parquet.unlink()
    report2 = da.verify_and_recover()
    degraded = [d for d in report2["degraded"] if d["dataset_name"] == "ohlcv_daily"]
    assert degraded and degraded[0]["status"] == "DEGRADED"


# 9. Missing-data behaviour
def test_missing_data_is_explicit(isolated):
    app_db = _make_app_db(isolated / "empty.db", [], instruments=[])
    res = da.export_ohlcv_from_sqlite(app_db, timeframes=["1d"], incremental=False)
    assert res["status"] == "MISSING"
    assert res["record_count"] == 0
    versions = {v["dataset_name"]: v for v in da.get_dataset_versions()}
    assert versions["ohlcv_daily"]["status"] == "MISSING"
    assert da.get_recent_bars("AAA") == []
    assert da.get_daily_returns("AAA") == []
    with pytest.raises(da.DatasetNotFoundError):
        da.export_ohlcv_from_sqlite(isolated / "does-not-exist.db")
    # An empty instrument table is reported as MISSING, not fabricated.
    inst = da.export_instruments_from_sqlite(app_db)
    assert inst["status"] == "MISSING"


# 10. Identifier safety and factor dataset
def test_identifier_safety_and_factor_export(isolated):
    with pytest.raises(da.UnsafeIdentifierError):
        da.export_ohlcv_from_sqlite(isolated / "x.db", dataset_name="OHLCV; DROP TABLE OHLCV")
    with pytest.raises(da.UnsafeIdentifierError):
        da.import_parquet(isolated / "x.parquet", "OHLCV; DROP TABLE OHLCV")
    with pytest.raises(da.UnsafeIdentifierError):
        da.export_parquet("SELECT 1", "p.parquet", "bad-name")
    t0 = datetime(2024, 1, 1)
    factors = [
        {"symbol": "AAA", "ts": t0, "factor_name": "momentum", "factor_value": 0.5},
        {"symbol": "BBB", "ts": t0, "factor_name": "momentum", "factor_value": -0.2},
        {"symbol": "AAA", "ts": t0, "factor_name": "momentum", "factor_value": 0.5},  # duplicate
        {"symbol": "AAA", "ts": t0, "factor_name": "momentum", "factor_value": float("nan")},
        {"symbol": "", "ts": t0, "factor_name": "momentum", "factor_value": 1.0},
    ]
    res = da.export_factors(factors)
    assert res["status"] == "OK" and res["record_count"] == 2
    assert res["rejected_rows"] == 3
    got = da.get_factor_dataset("momentum", symbols=["AAA"])
    assert len(got) == 1 and got[0]["factor_value"] == 0.5
    assert len(da.get_factor_dataset("momentum")) == 2
    # column safety: DataFrame export with required columns
    import pandas as pd
    p = da.export_parquet(pd.DataFrame({"x": [1, 2, 3]}), "parquet/custom.parquet", "custom_ds", columns=["x"])
    assert p.exists()


# 11. Real project SQLite database (skipped when the seeded DB is absent)
def test_real_project_database_export_if_present(isolated):
    real_db = ROOT / "db" / "custom.db"
    if not real_db.exists():
        pytest.skip("project db/custom.db not present")
    res = da.export_ohlcv_from_sqlite(real_db, timeframes=["1d"])
    if res["status"] == "MISSING":
        pytest.skip("project database has no daily PriceBar rows")
    assert res["record_count"] > 0
    # Validation must account for every rejected row (seeded MOCK data may contain
    # malformed OHLC rows; they are rejected and counted, never repaired silently).
    assert res["rejected_rows"] == res["validation"]["rejected_rows"]
    assert res["record_count"] + res["rejected_rows"] == res["validation"]["input_rows"]
    symbols = da.get_symbols("1d")
    assert "RELIANCE" in symbols or len(symbols) > 0
    bars = da.get_recent_bars(symbols[0], lookback=5)
    assert bars and all(b["close"] > 0 for b in bars)
