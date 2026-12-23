"""Regression tests for the backtesting execution engine (Phase 1 remediation).

Covers the audited defects and the required scenarios:
  entry-day stop/target, both-barriers ambiguity, gaps through stops (long and
  short), entry rejection, partial entry/exit, direction-correct targets,
  long/short symmetry, NEXT_OPEN rule exits (never same-close), MARKET_ON_CLOSE
  guard, LIMIT policy with time-in-force, final-equity/ledger invariants,
  independent vs continuous evaluation modes, monthly calendar attribution,
  and explicit execution-fidelity modes.
"""
import math

import pytest

from alpha import backtest as bt


# ───────────────────────────── helpers ─────────────────────────────

def _bars(specs, start="2025-01-01"):
    """specs: list of (o, h, l, c, v) tuples → bar dicts with daily timestamps."""
    from datetime import date, timedelta
    d0 = date.fromisoformat(start)
    out = []
    for k, (o, h, l, c, v) in enumerate(specs):
        ts = (d0 + timedelta(days=k)).isoformat() + "T15:30:00+05:30"
        out.append({"ts": ts, "o": float(o), "h": float(h), "l": float(l),
                    "c": float(c), "v": float(v)})
    return out


def _register_signal(monkeypatch, sig_fn, stop_pct=5.0, target_pct=0.0, allow_short=True):
    """Register a deterministic test strategy whose signal is fully controlled."""
    name = "TEST_SIG"
    monkeypatch.setitem(bt.SIGNAL_FN, name, sig_fn)
    monkeypatch.setitem(bt.STRATEGIES, name, {"stop_pct": stop_pct, "target_pct": target_pct,
                                              "allow_short": allow_short})
    return name


CFG = {"capital": 100_000.0, "risk_pct_per_trade": 0.5, "spread_bps": 0.0,
       "max_deploy_pct": 95.0, "seed": 7}


def _simulate(bars, name, params=None, cfg=None, start=0, end=None, equity=100_000.0):
    c = dict(CFG)
    c.update(cfg or {})
    p = dict(bt.STRATEGIES[name])
    p.update(params or {})
    p["strategy"] = name
    return bt._simulate(bars, name, p, c, start, len(bars) if end is None else end, equity)


# ─────────────────── 4.1 entry-day stop/target execution ───────────────────

def test_entry_day_stop_is_evaluated(monkeypatch):
    """A position opened at bar 6's open must be stopped out by bar 6's own low."""
    sig = lambda bars, i, params: 1 if i == 5 else 0
    name = _register_signal(monkeypatch, sig, stop_pct=5.0, target_pct=0.0)
    # entry bar 6: open 100, low 94 → stop 95 is touched on the entry day itself
    bars = _bars([(100, 101, 99, 100, 1000)] * 6 + [(100, 101, 94, 95, 1000)] + [(95, 96, 94, 95, 1000)] * 3)
    sim = _simulate(bars, name)
    assert sim["n_trades"] == 1
    t = sim["trades"][0]
    assert t["exit_reason"] == "STOP"
    assert t["entry_bar"] == 6 and t["exit_bar"] == 6, "entry-day candle must be evaluated"


def test_entry_day_target_is_evaluated(monkeypatch):
    sig = lambda bars, i, params: 1 if i == 5 else 0
    name = _register_signal(monkeypatch, sig, stop_pct=5.0, target_pct=5.0)
    bars = _bars([(100, 101, 99, 100, 1000)] * 6 + [(100, 106, 99, 105, 1000)] + [(105, 106, 104, 105, 1000)] * 3)
    sim = _simulate(bars, name)
    assert sim["n_trades"] == 1
    t = sim["trades"][0]
    assert t["exit_reason"] == "TARGET"
    assert t["entry_bar"] == 6 and t["exit_bar"] == 6


def test_entry_day_neither_barrier_hit(monkeypatch):
    sig = lambda bars, i, params: 1 if i == 5 else 0
    name = _register_signal(monkeypatch, sig, stop_pct=5.0, target_pct=5.0)
    bars = _bars([(100, 101, 99, 100, 1000)] * 6 + [(100, 102, 98, 101, 1000)] * 4)
    sim = _simulate(bars, name)
    assert sim["n_trades"] == 1
    assert sim["trades"][0]["exit_reason"] == "END_OF_TEST"
    assert sim["trades"][0]["exit_bar"] > 6, "no exit on the entry day when barriers are untouched"


def test_entry_day_both_barriers_conservative_stop_first(monkeypatch):
    """When both barriers are touched inside one daily bar, the default policy
    assumes the STOP filled first (worst case)."""
    sig = lambda bars, i, params: 1 if i == 5 else 0
    name = _register_signal(monkeypatch, sig, stop_pct=5.0, target_pct=5.0)
    bars = _bars([(100, 101, 99, 100, 1000)] * 6 + [(100, 107, 93, 100, 1000)] + [(100, 101, 99, 100, 1000)] * 3)
    sim = _simulate(bars, name)
    t = sim["trades"][0]
    assert t["exit_reason"] == "STOP"
    assert t["intrabar_ambiguity"] == "BOTH_BARRIERS_STOP_FIRST"


def test_entry_day_both_barriers_target_first_policy(monkeypatch):
    sig = lambda bars, i, params: 1 if i == 5 else 0
    name = _register_signal(monkeypatch, sig, stop_pct=5.0, target_pct=5.0)
    bars = _bars([(100, 101, 99, 100, 1000)] * 6 + [(100, 107, 93, 100, 1000)] + [(100, 101, 99, 100, 1000)] * 3)
    sim = _simulate(bars, name, cfg={"intrabar_policy": "TARGET_FIRST"})
    t = sim["trades"][0]
    assert t["exit_reason"] == "TARGET"
    assert t["intrabar_ambiguity"] == "BOTH_BARRIERS_TARGET_FIRST"


# ─────────────────── 4.1 gap handling ───────────────────

def test_gap_below_stop_for_long_fills_at_open(monkeypatch):
    sig = lambda bars, i, params: 1 if i == 5 else 0
    name = _register_signal(monkeypatch, sig, stop_pct=5.0)
    # entry bar 6 at 100; bar 7 OPENS at 93, below the 95 stop → honest open fill
    bars = _bars([(100, 101, 99, 100, 1000)] * 6 + [(100, 101, 99, 100, 1000),
                                                    (93, 94, 92, 93, 1000)] + [(93, 94, 92, 93, 1000)])
    sim = _simulate(bars, name)
    t = sim["trades"][0]
    assert t["exit_reason"] == "STOP_GAP"
    assert t["exit_price"] <= 93.0, "gap through the stop fills at the open, never at the stop"


def test_gap_above_stop_for_short_fills_at_open(monkeypatch):
    sig = lambda bars, i, params: -1 if i == 5 else 0
    name = _register_signal(monkeypatch, sig, stop_pct=5.0, allow_short=True)
    # short entry at 100, stop 105; bar 7 opens 108 → STOP_GAP at the open
    bars = _bars([(100, 101, 99, 100, 1000)] * 6 + [(100, 101, 99, 100, 1000),
                                                    (108, 109, 107, 108, 1000)] + [(108, 109, 107, 108, 1000)])
    sim = _simulate(bars, name)
    t = sim["trades"][0]
    assert t["side"] == "SHORT"
    assert t["exit_reason"] == "STOP_GAP"
    assert t["exit_price"] >= 108.0


# ─────────────────── 4.2 direction-correct targets + symmetry ───────────────────

@pytest.mark.parametrize("pct", [1.0, 2.5, 5.0, 10.0])
@pytest.mark.parametrize("entry", [50.0, 100.0, 333.0])
def test_long_short_target_symmetry(monkeypatch, pct, entry):
    """Long target = entry*(1+pct); short target = entry*(1-pct). Verifies the
    exit fills mirror around the entry for both directions."""
    sig = lambda bars, i, params: 1 if i == 5 else 0
    name = _register_signal(monkeypatch, sig, stop_pct=50.0, target_pct=pct, allow_short=True)
    up = entry * (1 + pct / 100.0)
    dn = entry * (1 - pct / 100.0)
    long_bars = _bars([(entry, entry * 1.001, entry * 0.999, entry, 1000)] * 6 +
                      [(entry, up * 1.01, entry * 0.99, up, 1000)] + [(up, up, up, up, 1000)])
    short_sig = lambda bars, i, params: -1 if i == 5 else 0
    monkeypatch.setitem(bt.SIGNAL_FN, name, short_sig)
    short_bars = _bars([(entry, entry * 1.001, entry * 0.999, entry, 1000)] * 6 +
                       [(entry, entry * 1.01, dn * 0.99, dn, 1000)] + [(dn, dn, dn, dn, 1000)])
    monkeypatch.setitem(bt.SIGNAL_FN, name, sig)
    sim_long = _simulate(long_bars, name)
    monkeypatch.setitem(bt.SIGNAL_FN, name, short_sig)
    sim_short = _simulate(short_bars, name)
    tl, ts = sim_long["trades"][0], sim_short["trades"][0]
    assert tl["exit_reason"] == "TARGET" and ts["exit_reason"] == "TARGET"
    assert tl["exit_price"] == pytest.approx(up, abs=0.51)
    assert ts["exit_price"] == pytest.approx(dn, abs=0.51)


def test_short_stop_is_above_entry(monkeypatch):
    sig = lambda bars, i, params: -1 if i == 5 else 0
    name = _register_signal(monkeypatch, sig, stop_pct=5.0, allow_short=True)
    bars = _bars([(100, 101, 99, 100, 1000)] * 6 + [(100, 101, 99, 100, 1000),
                                                    (104, 106, 103, 105, 1000)] + [(105, 105, 105, 105, 1000)])
    sim = _simulate(bars, name)
    t = sim["trades"][0]
    assert t["side"] == "SHORT" and t["exit_reason"] == "STOP"
    assert t["exit_price"] == pytest.approx(105.0, abs=0.51)


# ─────────────────── 4.1 entry rejection + partial fills ───────────────────

def test_entry_rejected_when_capital_cannot_buy_one_share(monkeypatch):
    sig = lambda bars, i, params: 1 if i == 5 else 0
    name = _register_signal(monkeypatch, sig, stop_pct=5.0)
    bars = _bars([(100, 101, 99, 100, 1000)] * 10)
    sim = _simulate(bars, name, equity=50.0)
    assert sim["entries_rejected"] == 1
    assert sim["n_trades"] == 0


def test_partial_entry_under_liquidity_cap(monkeypatch):
    sig = lambda bars, i, params: 1 if i == 5 else 0
    name = _register_signal(monkeypatch, sig, stop_pct=5.0)
    # bar volume 100 shares, 10% participation → max 10 shares on the entry bar
    bars = _bars([(100, 101, 99, 100, 100)] * 10)
    sim = _simulate(bars, name, cfg={"liquidity": {"max_participation_pct": 10.0}})
    assert sim["n_trades"] == 1
    t = sim["trades"][0]
    assert t["partial_entry"] is True
    assert t["qty"] == 10


def test_partial_exit_carries_remainder_to_next_open(monkeypatch):
    sig = lambda bars, i, params: 1 if i == 5 else 0
    name = _register_signal(monkeypatch, sig, stop_pct=5.0, target_pct=0.0)
    # entry bar 6: volume 1000 → 10% cap = 100 shares; stop bar 7: volume 50 → cap 5;
    # carry bar 8 opens ABOVE the stop so the pending remainder fills at its open
    bars = _bars([(100, 101, 99, 100, 1000)] * 6 +
                 [(100, 101, 99, 100, 1000),   # entry bar
                  (94, 94.5, 93, 94, 50),      # stop gap, only 5 shares liquid
                  (96, 97, 95.5, 96, 100000)])  # remainder exits at this open
    sim = _simulate(bars, name, cfg={"liquidity": {"max_participation_pct": 10.0},
                                     "risk_pct_per_trade": 100.0})
    closed_qty = sum(t["qty"] for t in sim["trades"])
    assert closed_qty == sim["trades"][0]["qty"] + sim["trades"][1]["qty"]
    assert sim["trades"][0]["partial"] is True
    assert sim["trades"][1]["exit_reason"].endswith("_PARTIAL_CARRY")
    assert sim["trades"][-1]["remaining_qty"] == 0


# ─────────────────── 4.3 rule-exit execution policies ───────────────────

def test_rule_exit_fills_at_next_open_never_same_close(monkeypatch):
    sig = lambda bars, i, params: 1 if i == 5 else 0
    name = _register_signal(monkeypatch, sig, stop_pct=50.0)
    monkeypatch.setattr(bt, "_exit_rules", lambda bars, i, pos, params: 0 if i == 8 else 1)
    # bar 8 close 99 generates the rule exit; bar 9 open 102 must be the fill
    bars = _bars([(100, 101, 99, 100, 1000)] * 6 +
                 [(100, 101, 99, 100, 1000), (100, 101, 99, 100, 1000),
                  (100, 100.5, 98.5, 99, 1000),      # bar 8: signal close 99
                  (102, 103, 101, 102, 1000)] +      # bar 9: exit at open 102
                 [(102, 103, 101, 102, 1000)])
    sim = _simulate(bars, name)
    t = [x for x in sim["trades"] if x["exit_reason"] == "RULE_EXIT"][0]
    assert t["exit_bar"] == 9
    assert t["exit_price"] == pytest.approx(102.0, abs=0.15), "fill at next open, not the signal close"
    assert t["exit_price"] != pytest.approx(99.0)


def test_market_on_close_rejected_for_close_computed_signals(monkeypatch):
    sig = lambda bars, i, params: 1 if i == 5 else 0
    name = _register_signal(monkeypatch, sig, stop_pct=50.0)
    monkeypatch.setattr(bt, "_exit_rules", lambda bars, i, pos, params: 0 if i == 8 else 1)
    bars = _bars([(100, 101, 99, 100, 1000)] * 10)
    with pytest.raises(ValueError, match="MARKET_ON_CLOSE is not permitted"):
        _simulate(bars, name, cfg={"execution_policy": "MARKET_ON_CLOSE"})


def test_market_on_close_allowed_for_pre_close_signals(monkeypatch):
    sig = lambda bars, i, params: 1 if i == 5 else 0
    name = _register_signal(monkeypatch, sig, stop_pct=50.0)
    monkeypatch.setattr(bt, "_exit_rules", lambda bars, i, pos, params: 0 if i == 8 else 1)
    bars = _bars([(100, 101, 99, 100, 1000)] * 6 +
                 [(100, 101, 99, 100, 1000), (100, 101, 99, 100, 1000),
                  (100, 100.5, 98.5, 99, 1000)] + [(99, 99, 99, 99, 1000)])
    sim = _simulate(bars, name, params={"signal_timing": "PRE_CLOSE"},
                    cfg={"execution_policy": "MARKET_ON_CLOSE"})
    t = [x for x in sim["trades"] if x["exit_reason"] == "RULE_EXIT_MOC"][0]
    assert t["exit_bar"] == 8


def test_limit_exit_policy_fills_at_limit(monkeypatch):
    sig = lambda bars, i, params: 1 if i == 5 else 0
    name = _register_signal(monkeypatch, sig, stop_pct=50.0)
    monkeypatch.setattr(bt, "_exit_rules", lambda bars, i, pos, params: 0 if i == 8 else 1)
    # rule exit at bar 8 close 100 → sell limit 100.3; bar 9 reaches it
    bars = _bars([(100, 101, 99, 100, 1000)] * 6 +
                 [(100, 101, 99, 100, 1000), (100, 101, 99, 100, 1000),
                  (100, 100.5, 98.5, 100, 1000),
                  (100.1, 101, 99.9, 100.5, 1000)] + [(100.5, 101, 100, 100.5, 1000)])
    sim = _simulate(bars, name, cfg={"execution_policy": "LIMIT", "exit_limit_pct": 0.3})
    t = [x for x in sim["trades"] if x["exit_reason"] == "RULE_EXIT_LIMIT"][0]
    assert t["exit_price"] == pytest.approx(100.3, abs=0.01)


def test_limit_exit_expires_to_market_after_ttl(monkeypatch):
    sig = lambda bars, i, params: 1 if i == 5 else 0
    name = _register_signal(monkeypatch, sig, stop_pct=50.0)
    monkeypatch.setattr(bt, "_exit_rules", lambda bars, i, pos, params: 0 if i == 8 else 1)
    # limit 100.3 never reached after bar 8 → TTL 3 → market at bar 12 open
    specs = [(100, 100.1, 99.9, 100, 1000)] * 8 + \
            [(100, 100.2, 99.8, 100, 1000)] * 3 + [(99.5, 100, 99, 99.5, 1000)] * 2
    bars = _bars(specs)
    sim = _simulate(bars, name, cfg={"execution_policy": "LIMIT", "exit_limit_pct": 0.3,
                                     "order_ttl_bars": 3})
    t = [x for x in sim["trades"] if "TTL_MARKET" in x["exit_reason"]][0]
    assert t["exit_bar"] == 11  # placed at bar 8 close; ttl 3 → expires on bar 11
    assert t["exit_price"] == pytest.approx(99.5, abs=0.15)


# ─────────────────── 4.4 final equity + accounting ledger ───────────────────

def _trending_bars(n=400, base=100.0):
    import zlib
    h = zlib.crc32(b"regression".__str__().encode())
    bars, px = [], base
    for i in range(n):
        step = ((h := (h * 1103515245 + 12345) & 0x7FFFFFFF) % 1000 - 500) / 50000.0
        px = max(1.0, px * (1 + step + 0.002))
        o = px * 0.998
        c = px
        bars.append({"ts": f"2025-{(i // 28) % 12 + 1:02d}-{i % 28 + 1:02d}T15:30:00+05:30",
                     "o": round(o, 2), "h": round(max(o, c) * 1.008, 2),
                     "l": round(min(o, c) * 0.992, 2), "c": round(c, 2),
                     "v": 100000 + (h % 50000)})
    return bars


def test_final_equity_equals_metrics_and_ledger():
    """simulation.final_equity == metrics.final_equity == start + Σ trade net P&L."""
    sim = _simulate(_trending_bars(), "SMA_CROSS", params={"fast": 10, "slow": 30})
    assert sim["final_equity"] == sim["equity_curve"][-1]["equity"]
    ledger = 100_000.0 + sum(t["net_pnl"] for t in sim["trades"])
    assert sim["final_equity"] == pytest.approx(ledger, abs=0.05)


def test_end_of_test_liquidation_recorded_before_final_point(monkeypatch):
    sig = lambda bars, i, params: 1 if i == 5 else 0
    name = _register_signal(monkeypatch, sig, stop_pct=50.0)
    bars = _bars([(100, 101, 99, 100, 1000)] * 10)
    sim = _simulate(bars, name)
    assert sim["trades"][-1]["exit_reason"] == "END_OF_TEST"
    assert sim["equity_curve"][-1]["equity"] == sim["final_equity"]


# ─────────────────── 4.5 evaluation modes ───────────────────

def test_independent_mode_never_concaturates():
    r = bt.run(_trending_bars(), "SMA_CROSS", {"fast": 10, "slow": 30}, {"capital": 100000})
    assert r["evaluation_mode"] == "INDEPENDENT"
    assert all(f.get("capital_base") == "independent" for f in r["folds"])
    assert "continuous" not in r or r["continuous"] is None


def test_continuous_mode_carries_capital_across_boundaries():
    bars = _trending_bars()
    r_ind = bt.run(bars, "SMA_CROSS", {"fast": 10, "slow": 30}, {"capital": 100000})
    r_con = bt.run(bars, "SMA_CROSS", {"fast": 10, "slow": 30},
                   {"capital": 100000, "evaluation_mode": "CONTINUOUS"})
    assert r_con["evaluation_mode"] == "CONTINUOUS"
    assert all(f.get("capital_base") == "continuous" for f in r_con["folds"])
    # the train prefix is the identical simulation in both modes
    assert r_con["train"]["net_return_pct"] == pytest.approx(r_ind["train"]["net_return_pct"], abs=1e-6)
    # continuous train+test compound to the single full-period return
    compounded = (1 + r_con["train"]["net_return_pct"] / 100) * (1 + r_con["test"]["net_return_pct"] / 100) - 1
    assert r_con["continuous"]["net_return_pct"] == pytest.approx(compounded * 100, abs=0.01)


# ─────────────────── 4.6 monthly calendar attribution ───────────────────

def _curve(points):
    return [{"ts": f"{m}-01T15:30:00+05:30", "equity": e} for m, e in points]


def test_monthly_return_uses_month_end_not_next_month_first_day():
    # Dec ends at 110; Jan 2 moves to 121 — December's return must be 10%, not 21%.
    curve = [
        {"ts": "2024-12-31T15:30:00+05:30", "equity": 110.0},
        {"ts": "2025-01-02T15:30:00+05:30", "equity": 121.0},
        {"ts": "2025-01-31T15:30:00+05:30", "equity": 121.0},
    ]
    m = bt._metrics([], curve, 100.0)["monthly_returns_pct"]
    assert m["2024-12"] == pytest.approx(10.0)
    assert m["2025-01"] == pytest.approx(10.0)  # 121/110 - 1


def test_monthly_handles_year_transition_and_missing_months():
    curve = [
        {"ts": "2024-11-29T15:30:00+05:30", "equity": 105.0},
        {"ts": "2024-12-31T15:30:00+05:30", "equity": 110.0},
        {"ts": "2025-01-31T15:30:00+05:30", "equity": 99.0},
        # February has no trading sessions in this synthetic calendar
        {"ts": "2025-03-31T15:30:00+05:30", "equity": 108.9},
    ]
    m = bt._metrics([], curve, 100.0)["monthly_returns_pct"]
    assert list(m.keys()) == ["2024-11", "2024-12", "2025-01", "2025-03"]
    assert m["2024-11"] == pytest.approx(5.0)
    assert m["2024-12"] == pytest.approx(round(110.0 / 105.0 * 100 - 100, 2), abs=0.01)
    assert m["2025-01"] == pytest.approx(-10.0)
    assert m["2025-03"] == pytest.approx(10.0)


def test_months_without_positions_still_report_flat_equity():
    curve = [
        {"ts": "2025-04-30T15:30:00+05:30", "equity": 100.0},
        {"ts": "2025-05-30T15:30:00+05:30", "equity": 100.0},
    ]
    m = bt._metrics([], curve, 100.0)["monthly_returns_pct"]
    assert m == {"2025-04": 0.0, "2025-05": 0.0}


# ─────────────────── 4.9 execution fidelity modes ───────────────────

@pytest.mark.parametrize("fidelity", ["TICK", "ORDER_BOOK"])
def test_unimplemented_fidelity_modes_are_rejected(monkeypatch, fidelity):
    sig = lambda bars, i, params: 0
    name = _register_signal(monkeypatch, sig, stop_pct=5.0)
    with pytest.raises(ValueError, match="FIDELITY_NOT_IMPLEMENTED"):
        _simulate(_bars([(100, 101, 99, 100, 1000)] * 10), name, cfg={"fidelity": fidelity})


@pytest.mark.parametrize("fidelity", ["DAILY_OHLC", "INTRADAY_BAR"])
def test_supported_fidelity_modes_run(monkeypatch, fidelity):
    sig = lambda bars, i, params: 0
    name = _register_signal(monkeypatch, sig, stop_pct=5.0)
    sim = _simulate(_bars([(100, 101, 99, 100, 1000)] * 10), name, cfg={"fidelity": fidelity})
    assert sim["final_equity"] > 0


def test_run_reports_execution_metadata():
    r = bt.run(_trending_bars(), "SMA_CROSS", {"fast": 10, "slow": 30},
               {"capital": 100000, "data_source": "MOCK", "data_license": "internal"})
    ex = r["execution"]
    assert ex["fidelity"] == "DAILY_OHLC"
    assert ex["execution_policy"] == "NEXT_OPEN"
    assert ex["intrabar_ambiguity_policy"] == "CONSERVATIVE_STOP_FIRST"
    assert ex["data_source"] == "MOCK"
    assert "NOT tick-level" in ex["note"]
