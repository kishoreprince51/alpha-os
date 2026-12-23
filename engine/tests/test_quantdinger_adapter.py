"""Tests for alpha.quantdinger_adapter — real cloned library discovery."""
import pytest

from alpha import quantdinger_adapter as qd
from alpha.strategy_registry import StrategyRegistry


def test_vendor_is_cloned_and_counts_match_catalog():
    inv = qd.inventory()
    if inv["status"] == "VENDOR_MISSING":
        pytest.skip("vendor/quantdinger not cloned")
    assert inv["counts"]["strategies"] == 205
    assert inv["counts"]["indicators"] == 444
    assert inv["counts"]["mcp_tools"] == 80
    assert inv["license"] == "Apache-2.0"
    assert inv["commit_sha"] and len(inv["commit_sha"]) == 40


def test_all_current_strategies_are_crypto_and_need_adaptation():
    inv = qd.inventory()
    if inv["status"] != "OK":
        pytest.skip("vendor not cloned")
    assert inv["all_strategies_crypto"] is True
    assert inv["strategies_needing_india_adaptation"] == 205
    s = inv["strategies"][0]
    assert s["symbols"] and s["symbols"][0].startswith("Crypto:")
    assert s["needs_india_adaptation"] is True


def test_parse_params_and_metadata():
    params = qd.parse_params('# @param length int 20 range=2:200:1\n# @param mode str fast values=fast,slow\n')
    assert params[0]["name"] == "length" and params[0]["type"] == "int"
    assert params[0]["range"] == [2.0, 200.0]
    assert params[1]["values"] == ["fast", "slow"]
    inv = qd.inventory()
    if inv["status"] != "OK":
        pytest.skip("vendor not cloned")
    s = inv["strategies"][0]
    assert len(s["params"]) >= 1
    assert s["family"] in ("TREND_FOLLOWING", "BREAKOUT", "MOMENTUM", "MEAN_REVERSION", "REVERSAL")


def test_indicators_are_chart_only():
    inv = qd.inventory()
    if inv["status"] != "OK":
        pytest.skip("vendor not cloned")
    assert inv["chart_only_indicators"] == 444
    ind = inv["indicators"][0]
    assert ind["name"]
    assert ind["chart_only"] is True
    assert any(p["name"] for p in ind["params"])


def test_register_all_strategies_idempotent():
    inv = qd.inventory()
    if inv["status"] != "OK":
        pytest.skip("vendor not cloned")
    reg = StrategyRegistry()
    r1 = qd.register_strategies(reg, inv)
    assert r1["added"] == 205 and r1["skipped"] == 0
    assert len(reg.all()) == 205
    r2 = qd.register_strategies(reg, inv)
    assert r2["added"] == 0 and r2["skipped"] == 205
    one = reg.get("QD-STRAT-001")
    assert one["license"] == "Apache-2.0"
    assert one["source_repository"] == "OpenByteInc/QuantDinger"
    assert one["target_market"] == "CRYPTO_PERP"
    assert one["needs_india_adaptation"] is True


def test_adapt_to_india_preserves_original():
    inv = qd.inventory()
    if inv["status"] != "OK":
        pytest.skip("vendor not cloned")
    reg = StrategyRegistry()
    qd.register_strategies(reg, inv)
    parent = reg.get("QD-STRAT-001")
    ad = qd.adapt_strategy_to_india(parent, symbol="RELIANCE", exchange="NSE", asset_class="EQUITY")
    assert ad["target_market"] == "NSE"
    assert ad["parent_strategy_id"] == "QD-STRAT-001"
    assert ad["original_source_snapshot"]["license"] == "Apache-2.0"
    assert ad["original_source_snapshot"]["original_market"] == "CRYPTO_PERP"
    assert any("Asia/Kolkata" in a for a in ad["target_market_adaptations"])
    assert any("paper.charges" in a for a in ad["target_market_adaptations"])
    # original untouched
    assert reg.get("QD-STRAT-001")["target_market"] == "CRYPTO_PERP"
