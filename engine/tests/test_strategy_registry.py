"""Tests for alpha.strategy_registry — lifecycle, duplicates, adaptation, filters."""
import pytest

from alpha import EngineError
from alpha.strategy_registry import (
    StrategyRegistry, signal_signature, similarity, validate_metadata,
)


def _entry(**kw):
    base = dict(
        strategy_id="STRAT-001", name="EMA Crossover", family="TREND_FOLLOWING",
        source_repository="quantdinger", source_url="https://example/1",
        author="alice", commit_sha="abc123", license="Apache-2.0",
        target_market="NSE", asset_class="EQUITY", timeframe="1d",
        source_code_location="strategies/ema.py", compiler_status="OK",
        backtest_status="PENDING", walk_forward_status="PENDING",
        ml_status="PENDING", paper_status="PENDING", live_approval_status="DISABLED",
        indicator_dependencies=["EMA"], entry_conditions="EMA fast crosses above slow",
        exit_conditions="EMA fast crosses below slow", stop_loss_rules="2% stop",
    )
    base.update(kw)
    return base


def test_validate_metadata_ok_and_missing():
    assert validate_metadata(_entry()) == []
    assert "missing:license" in validate_metadata(_entry(license=""))
    assert any(p.startswith("unknown_family") for p in validate_metadata(_entry(family="NOPE")))


def test_add_and_get():
    r = StrategyRegistry()
    e = r.add(_entry())
    assert e["lifecycle_state"] == "DISCOVERED"
    assert r.get("STRAT-001")["name"] == "EMA Crossover"
    with pytest.raises(EngineError):
        r.get("MISSING")


def test_lifecycle_linear_and_illegal():
    r = StrategyRegistry([_entry()])
    r.transition("STRAT-001", "LICENSE_VERIFIED", "verified apache")
    r.transition("STRAT-001", "IMPORTED", "source imported")
    with pytest.raises(EngineError):
        r.transition("STRAT-001", "APPROVED_FOR_REVIEW")  # skips states
    with pytest.raises(EngineError):
        r.transition("STRAT-001", "NORMALIZEDX")


def test_lifecycle_cannot_skip_and_can_reject():
    r = StrategyRegistry([_entry()])
    r.transition("STRAT-001", "REJECTED", "bad license")
    with pytest.raises(EngineError):
        r.transition("STRAT-001", "LICENSE_VERIFIED")


def test_duplicate_exact_and_near():
    r = StrategyRegistry([_entry()])
    dup = _entry(strategy_id="STRAT-002")
    r.add(dup)
    found = r.find_duplicates()
    assert any(x["kind"] == "EXACT" and {x["a"], x["b"]} == {"STRAT-001", "STRAT-002"} for x in found)
    assert signal_signature(dup) == signal_signature(r.get("STRAT-001"))
    assert similarity(_entry(), _entry()) == 1.0


def test_adapt_preserves_original_snapshot():
    r = StrategyRegistry([_entry()])
    ad = r.adapt("STRAT-001", dict(target_market="NSE_FNO", family="BREAKOUT",
                                   entry_conditions="Break 20-day high"),
                 hypothesis="breakout works on index futures")
    assert ad["parent_strategy_id"] == "STRAT-001"
    assert ad["original_source_snapshot"]["license"] == "Apache-2.0"
    assert ad["lifecycle_state"] == "DISCOVERED"
    parent = r.get("STRAT-001")
    assert parent["family"] == "TREND_FOLLOWING"  # original never overwritten


def test_filter_by_market_family_timeframe_source():
    r = StrategyRegistry([
        _entry(),
        _entry(strategy_id="STRAT-003", family="MOMENTUM", target_market="NSE_FNO",
               supported_timeframes=["1h", "1d"], source_repository="market-lab"),
    ])
    assert len(r.filter(market="NSE")) == 1
    assert len(r.filter(family="MOMENTUM")) == 1
    assert len(r.filter(timeframe="1h")) == 1
    assert len(r.filter(source="market-lab")) == 1
    assert len(r.filter(lifecycle_state="DISCOVERED")) == 2


def test_live_eligibility_is_separate_and_off_by_default():
    r = StrategyRegistry([_entry()])
    res = r.live_eligible("STRAT-001")
    assert res["eligible"] is False
    assert any("disabled" in x for x in res["reasons"])
