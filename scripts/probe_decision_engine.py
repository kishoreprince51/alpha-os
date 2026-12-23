"""Quick end-to-end probe of the senior trader decision flow (not a test file —
verification probe during development)."""
import sys, json, math
sys.path.insert(0, '/home/z/my-project/engine')

from alpha.trade_decision import evaluate_trade_request, build_context, assess_regime, analyze_setups


def mk_bars(n=260, start=100.0, drift=0.0035, seed=7, noise=0.006):
    import random
    rng = random.Random(seed)
    bars, px = [], start
    for i in range(n):
        o = px
        px *= (1 + drift + rng.uniform(-noise, noise * 1.2))
        h = max(o, px) * (1 + rng.uniform(0.001, 0.004))
        l = min(o, px) * (1 - rng.uniform(0.001, 0.004))
        bars.append({"ts": f"2025-{(i // 28) + 1:02d}-{(i % 28) + 1:02d}T00:00:00+00:00",
                     "o": round(o, 2), "h": round(h, 2), "l": round(l, 2),
                     "c": round(px, 2), "v": int(200000 + rng.randint(0, 100000))})
    return bars


bars = mk_bars()
index = mk_bars(260, 20000, 0.0012, 11)

payload = {
    "symbol": "TESTEQ", "strategy": "TREND_FOLLOW",
    "bars": bars, "index_bars": index,
    "breadth_rows": [{"symbol": f"S{i}", "ret_20d_pct": 2 + (i % 7)} for i in range(20)],
    "equity": 100000, "risk_fraction_pct": 0.5, "lot_size": 1, "tick_size": 0.05,
    "policy": {"min_risk_reward": 1.2, "max_single_stock_pct": 10.0},
    "liquidity": {"adv_value": 5_000_000_00, "trading_status": "ACTIVE", "freshness_minutes": 2,
                  "bid": round(bars[-1]["c"] * (1 - 0.0003), 2), "ask": round(bars[-1]["c"] * (1 + 0.0003), 2)},
    "account": {"cash": 100000, "margin": 100000},
    "data": {"fresh": True, "authorized": True, "purpose_labels": {"bars": "MOCK/RESEARCH"}},
    "exposure": {"positions": [], "config": {"max_sector_pct": 25, "max_single_stock_pct": 10,
                                             "max_open_positions": 8, "max_gross_exposure_pct": 300}},
}
out = evaluate_trade_request(payload)
print("VERDICT:", out["verdict"], "| reason:", out.get("reason_code"))
print("stages:", list(out.get("stages", {}).keys()))
if out["verdict"] == "TRADE_CANDIDATE":
    print("method:", out["trade_plan"]["method"], "side:", out["side"])
    print("entry:", out["trade_plan"]["preferred_entry"], "stop:", out["stop_plan"]["stop_price"],
          "T:", [t["price"] for t in out["target_plan"]["targets"]])
    print("qty:", out["sizing"]["qty"], "risk:", out["sizing"]["risk_amount"], "RR:", out["risk_reward"]["reward_risk_ratios"])
    print("checklist authorized:", out["checklist"]["authorized"],
          "summary:", out["checklist"]["summary"])
    print("fails:", [(i["no"], i["question"]) for i in out["checklist"]["items"] if i["state"] == "FAIL"])
print()
# NO_TRADE probes
p2 = dict(payload); p2["data"] = {"fresh": False, "authorized": True}
print("stale →", evaluate_trade_request(p2)["verdict"], evaluate_trade_request(p2)["reason_code"])
p3 = dict(payload); p3["bars"] = bars[:10]
print("few bars →", evaluate_trade_request(p3)["verdict"], evaluate_trade_request(p3)["reason_code"])
# manage + exit
from alpha.trade_decision import manage_position_request
m = manage_position_request({
    "position": {"side": "LONG", "qty": 100, "entry": 100.0, "current_stop": 96.0,
                 "initial_stop": 96.0, "be_armed": False, "highest": 100, "lowest": 100,
                 "bars_held": 2},
    "market": {"last_price": 103.0, "bars": bars[-25:]},
    "plan": {"stop_management": {}, "targets": [{"no": 1, "price": 105.0}]},
})
print("manage:", m["final"]["action"], m["final"].get("new_stop"), "|", m["final"].get("detail"))
m2 = manage_position_request({
    "position": {"side": "LONG", "qty": 100, "entry": 100.0, "current_stop": 100.5,
                 "initial_stop": 96.0, "be_armed": True, "highest": 105, "lowest": 100,
                 "bars_held": 9},
    "market": {"last_price": 99.0},
    "plan": {"time_stop_bars": 8, "targets": []},
})
print("time stop:", m2["final"]["action"], "|", m2["final"].get("reason"))
m3 = manage_position_request({
    "position": {"side": "LONG", "qty": 100, "entry": 100.0, "current_stop": 101.0,
                 "initial_stop": 96.0, "be_armed": True, "highest": 106, "lowest": 100, "bars_held": 3},
    "market": {"last_price": 96.5},
    "plan": {"targets": []},
    "risk_state": {},
})
print("stop hit:", m3["final"]["action"], m3["final"].get("exit_signal"), "mandatory:", m3["final"].get("mandatory"))
# trade review
from alpha.trade_decision import post_trade_review_request
rev = post_trade_review_request({
    "trade": {"side": "LONG", "qty": 100, "entry_price": 100.0, "exit_price": 104.0,
              "entry_at": "2025-06-01T09:30:00+00:00", "exit_at": "2025-06-05T15:30:00+00:00",
              "pnl": 380.0, "charges": 20.0, "slippage_rs": 35.0, "exit_reason": "TARGET",
              "strategy": "TREND_FOLLOW"},
    "plan": {"stop_price": 98.0, "entry_zone": [99.5, 100.5]},
    "bars": [{"h": 101.0, "l": 99.0}, {"h": 102.5, "l": 99.8}, {"h": 104.2, "l": 101.0}],
})
print("review: R=", rev["r_multiple"], "MFE=", rev["mfe"], "MAE=", rev["mae"], "entry_q=", rev["entry_quality"], "flags=", len(rev["flags"]))
# F&O
from alpha.trade_decision.fno_strategy import evaluate_strategy
fno_out = evaluate_strategy("IRON_CONDOR",
    [{"option": "PE", "side": "SELL", "strike": 95, "premium": 2.0, "lots": 1, "lot_size": 75},
     {"option": "PE", "side": "BUY", "strike": 90, "premium": 1.0, "lots": 1, "lot_size": 75},
     {"option": "CE", "side": "SELL", "strike": 105, "premium": 2.0, "lots": 1, "lot_size": 75},
     {"option": "CE", "side": "BUY", "strike": 110, "premium": 1.0, "lots": 1, "lot_size": 75}],
    {"lot_size": 75, "spot": 100, "atm_iv": 14.0, "strategy": "IRON_CONDOR"},
    spot=100, t_years=0.02, ivs={("PE", 95): 0.14, ("PE", 90): 0.13, ("CE", 105): 0.15, ("CE", 110): 0.16},
    dte_days=4, atm_iv_history=[12 + (i % 8) for i in range(80)])
print("fno:", fno_out["status"], "| margin≈", fno_out["margin"]["margin_total_approx"],
      "| payoff max_loss:", fno_out["payoff"]["max_loss_in_range"], "| greeks Δ:", fno_out["greeks"]["portfolio_greeks"]["delta"],
      "| iv_rank:", fno_out["iv_analytics"]["iv_rank"])
print("ALL PROBES DONE")
