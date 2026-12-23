"""Stages 7-11: robustness, walk-forward/OOS, regime testing, independent engine
comparison and ML/prediction validation.

Reuses engine.alpha.robustness, engine.alpha.backtest, alpha_strategy_intelligence
(regime detection, purged splits, meta-labelling), engine.alpha.quant and
engine.alpha.model_registry / alpha_strategy_intelligence.registry.
"""
from __future__ import annotations

from typing import Any

import numpy as np

from alpha import backtest as bt
from alpha import robustness as rb

from .constants import DEFAULT_GATES, REQUIRED_REVIEW_ROLES
from .core import _backtest_config, _run_backtest, canonical_hash, crit, stage_result, ts_num


# ───────────────────────── Stage 7 ─────────────────────────
def _full_simulation(ctx: dict) -> dict:
    cache = ctx.setdefault("_cache", {})
    if "full_sim" in cache:
        return cache["full_sim"]
    s = ctx.get("strategy") or {}
    cfg = ctx.get("config") or {}
    bars = ctx.get("bars") or []
    es = s.get("engine_strategy")
    p = dict(bt.STRATEGIES[es]); p.update(s.get("params") or {}); p["strategy"] = es
    sim_cfg = _backtest_config(cfg)
    res = bt._simulate(bars, es, p, sim_cfg, 0, len(bars), float(sim_cfg["capital"]))
    cache["full_sim"] = res
    cache["full_params"] = p
    cache["full_cfg"] = sim_cfg
    return res


def _trade_returns(trades: list[dict]) -> list[float]:
    out = []
    for t in trades:
        denom = float(t.get("entry_price", 0) or 0) * float(t.get("qty", 0) or 0)
        pnl = float(t.get("net_pnl", 0) or 0)
        if denom > 0 and np.isfinite(pnl):
            out.append(pnl / denom)
    return out


def _default_grid(es: str, params: dict) -> dict[str, list]:
    if es == "SMA_CROSS":
        fast = int(params.get("fast", 20)); slow = int(params.get("slow", 50))
        return {
            "fast": sorted(set([max(2, fast - 2), fast, fast + 2])),
            "slow": sorted(set([max(3, slow - 5), slow, slow + 5])),
        }
    if es == "RSI_REVERSION":
        n = int(params.get("n", 14)); b = params.get("buy_below", 30); e = params.get("exit_above", 50)
        return {"n": sorted(set([max(2, n - 2), n, n + 2])), "buy_below": [b - 5, b, b + 5], "exit_above": [e - 5, e, e + 5]}
    if es == "BREAKOUT_20":
        n = int(params.get("n", 20))
        return {"n": sorted(set([max(2, n - 5), n, n + 5]))}
    if es == "SUPERTREND":
        per = int(params.get("period", 10)); mult = float(params.get("mult", 3.0))
        return {"period": sorted(set([max(2, per - 2), per, per + 2])), "mult": [round(max(0.5, mult - 0.5), 2), mult, round(mult + 0.5, 2)]}
    return {"x": [1]}


def stage_7_robustness(ctx: dict) -> dict:
    s = ctx.get("strategy") or {}
    cfg = ctx.get("config") or {}
    bars = ctx.get("bars") or []
    es = s.get("engine_strategy")
    params = dict(s.get("params") or {})
    criteria, reasons, warnings = [], [], []
    sim = _full_simulation(ctx)
    trades = sim.get("trades") or []
    min_trades = max(int(cfg.get("min_trades", DEFAULT_GATES["min_trades"])), 5)
    criteria.append(crit("robustness_trade_sample", len(trades) >= min_trades, f"trades={len(trades)}, need>={min_trades}"))
    if len(trades) < min_trades:
        reasons.append(f"INSUFFICIENT_TRADES: robustness sample {len(trades)} < {min_trades}")
    returns = _trade_returns(trades)
    mc = {}; boot = {}
    if len(returns) >= 3:
        sims = int(cfg.get("mc_sims", 500))
        mc = rb.monte_carlo_reshuffle(returns, sims=sims, seed=int(cfg.get("seed", 7)), ruin_level=float(cfg.get("ruin_level", 0.5)))
        boot = rb.bootstrap(returns, sims=sims, seed=int(cfg.get("seed", 7)))
        max_ruin = float(cfg.get("max_ruin_probability", 0.05))
        criteria.append(crit("monte_carlo_ruin_probability", mc["ruin_probability"] <= max_ruin,
                             f"ruin_prob={mc['ruin_probability']} <= {max_ruin}"))
        if mc["ruin_probability"] > max_ruin:
            reasons.append(f"ruin probability {mc['ruin_probability']} exceeds {max_ruin}")
        criteria.append(crit("bootstrap_expectancy_positive", boot["mean_ci_p5_pct"] > 0,
                             f"mean={boot['mean_trade_pct']}% CI p5={boot['mean_ci_p5_pct']}% p95={boot['mean_ci_p95_pct']}%"))
        if boot["mean_ci_p5_pct"] <= 0:
            reasons.append("bootstrap 90% confidence interval for mean trade return includes zero or is negative")
    else:
        criteria.append(crit("monte_carlo_ruin_probability", False, "not enough trades"))
        criteria.append(crit("bootstrap_expectancy_positive", False, "not enough trades"))
        reasons.append("INSUFFICIENT_TRADES: cannot run Monte Carlo / bootstrap")
    # parameter sensitivity using the real simulation kernel
    grid = cfg.get("robustness_grid") or _default_grid(es, params)
    # keep the grid small and deterministic: at most 3 values per parameter
    grid = {k: list(v)[:3] for k, v in grid.items()}
    base_p = dict(bt.STRATEGIES[es]); base_p.update(params); base_p["strategy"] = es
    sim_cfg = _backtest_config(cfg)

    def objective(trial: dict) -> float:
        pp = dict(base_p); pp.update(trial)
        try:
            res = bt._simulate(bars, es, pp, sim_cfg, 0, len(bars), float(sim_cfg["capital"]))
            return float(res.get("net_return_pct", -999.0))
        except Exception:
            return -999.0

    try:
        sens = rb.parameter_sensitivity(objective, grid)
        sens_ok = bool(sens.get("stable"))
        criteria.append(crit("parameter_sensitivity_stable", sens_ok,
                             f"fragile_parameters={sens.get('fragile_parameters')}, spread={ {k: v['spread'] for k, v in sens['per_parameter'].items()} }"))
        if not sens_ok:
            reasons.append(f"fragile parameters (objective collapses on small change): {sens.get('fragile_parameters')}")
    except Exception as e:
        sens = {"error": str(e)}
        sens_ok = False
        criteria.append(crit("parameter_sensitivity_stable", False, str(e)))
        reasons.append(f"parameter sensitivity failed: {e}")
    warnings.append("parameter grid searched at most 3 values per parameter; a wider grid requires separate approval")
    passed = all(c["passed"] for c in criteria)
    return stage_result("PASSED" if passed else "FAILED", criteria, reasons, warnings, metrics={
        "n_trades_full": len(trades),
        "monte_carlo": {k: v for k, v in mc.items() if k != "labels"},
        "bootstrap": {k: v for k, v in boot.items() if k != "labels"},
        "parameter_sensitivity": sens,
        "grid": grid,
    })


# ───────────────────────── Stage 8 ─────────────────────────
def stage_8_walk_forward(ctx: dict) -> dict:
    s = ctx.get("strategy") or {}
    cfg = ctx.get("config") or {}
    bars = ctx.get("bars") or []
    es = s.get("engine_strategy")
    params = dict(s.get("params") or {})
    criteria, reasons, warnings = [], [], []
    r = (ctx.get("_cache") or {}).get("backtest")
    if r is None:
        r = _run_backtest(bars, es, params, cfg)
        ctx.setdefault("_cache", {})["backtest"] = r
    train = r.get("train") or {}
    test = r.get("test") or {}
    folds = r.get("folds") or []
    min_oos = int(cfg.get("min_oos_trades", max(3, int(cfg.get("min_trades", 20)) // 2)))
    max_delta = float(cfg.get("max_stability_delta_pct", 60.0))
    min_pf = float(cfg.get("min_profit_factor", 1.2))
    test_trades = int(test.get("n_trades", 0) or 0)
    test_net = float(test.get("net_return_pct", 0.0) or 0.0)
    train_net = float(train.get("net_return_pct", 0.0) or 0.0)
    pf = test.get("profit_factor")
    criteria.append(crit("oos_trade_sample", test_trades >= min_oos, f"oos_trades={test_trades}, need>={min_oos}"))
    if test_trades < min_oos:
        reasons.append(f"INSUFFICIENT_OOS_TRADES: {test_trades} < {min_oos}")
    criteria.append(crit("oos_positive_net_return", test_net > 0, f"oos_net={round(test_net, 4)}%"))
    if test_net <= 0:
        reasons.append(f"out-of-sample net return is not positive: {round(test_net, 4)}%")
    pf_ok = (pf is None and test_net > 0) or (pf is not None and float(pf) >= min_pf)
    criteria.append(crit("oos_profit_factor", pf_ok, f"pf={pf}, min={min_pf}"))
    if not pf_ok:
        reasons.append(f"out-of-sample profit factor {pf} below minimum {min_pf}")
    delta = abs(train_net - test_net)
    criteria.append(crit("oos_stability_delta", delta <= max_delta, f"|train {round(train_net, 3)}% - test {round(test_net, 3)}%| = {round(delta, 3)}pp <= {max_delta}pp"))
    if delta > max_delta:
        reasons.append(f"in-sample vs out-of-sample divergence {round(delta, 2)}pp exceeds {max_delta}pp")
    fold_nets = [float(f.get("net_return_pct", 0.0) or 0.0) for f in folds]
    if fold_nets:
        pos_folds = sum(1 for x in fold_nets if x > 0)
        worst = min(fold_nets)
        max_dd = float(cfg.get("max_drawdown_pct", 30.0))
        criteria.append(crit("walk_forward_folds_usable", pos_folds >= max(1, len(fold_nets) // 2) and worst >= -max_dd,
                             f"folds={len(fold_nets)}, positive={pos_folds}, worst={round(worst, 3)}%"))
        if not (pos_folds >= max(1, len(fold_nets) // 2) and worst >= -max_dd):
            reasons.append("walk-forward folds are unstable or worse than drawdown limit")
    else:
        criteria.append(crit("walk_forward_folds_usable", False, "no walk-forward folds produced"))
        reasons.append("INSUFFICIENT_OOS_TRADES: no walk-forward folds produced")
    # parameter-selection isolation: parameters must be pinned in the strategy version, not tuned on test
    selected_on_test = bool(cfg.get("selected_on_test_period") or s.get("selected_on_test_period"))
    ok_isolation = not selected_on_test
    criteria.append(crit("parameter_selection_isolated", ok_isolation,
                         "params hash " + canonical_hash({"strategy": es, "params": params}) + "; selection=precommitted"))
    if not ok_isolation:
        reasons.append("parameters were selected using the test period")
    # purge / embargo reported from the kernel
    purge_ok = r.get("simulated") is not None and int((r.get("config") or {}).get("folds", 3)) == int(cfg.get("folds", 3))
    criteria.append(crit("walk_forward_configuration_recorded", purge_ok, "train_split_pct=" + str(cfg.get("train_split_pct", 70))))
    experiment_fp = canonical_hash({
        "strategy": es, "params": params, "dataset": ctx.get("dataset_fingerprint"),
        "split": cfg.get("train_split_pct", 70), "folds": cfg.get("folds", 3),
    })
    passed = all(c["passed"] for c in criteria)
    return stage_result("PASSED" if passed else "FAILED", criteria, reasons, warnings, metrics={
        "train": train, "test": test, "folds": folds, "oos_trades": test_trades,
        "train_net_pct": round(train_net, 4), "oos_net_pct": round(test_net, 4),
        "stability_delta_pp": round(delta, 3),
        "parameter_selection": "PRECOMMITTED_ISOLATED",
        "experiment_fingerprint": experiment_fp,
        "repeated_testing_note": "each run gets a unique experiment fingerprint; repeated runs on the same data must not be presented as independent confirmation",
    })


# ───────────────────────── Stage 9 ─────────────────────────
def stage_9_regimes(ctx: dict) -> dict:
    from alpha_strategy_intelligence import regime as asi_regime

    s = ctx.get("strategy") or {}
    cfg = ctx.get("config") or {}
    bars = ctx.get("bars") or []
    es = s.get("engine_strategy")
    criteria, reasons, warnings = [], [], []
    min_samples = max(int(cfg.get("min_regime_samples", DEFAULT_GATES["min_regime_samples"])), 5)
    required = list(cfg.get("required_regimes", ["BULL_TREND", "BEAR_TREND", "RANGE_BOUND"]))
    numeric_bars = [dict(b, ts=ts_num(b["ts"])) for b in bars]
    det = asi_regime.detect(numeric_bars, method="vol_state", min_rows=60)
    if det.get("status") != "OK":
        return stage_result("BLOCKED", [crit("regime_detection", False, str(det))],
                            [f"regime detection unavailable: {det.get('detail')}"], metrics={"detection": {k: v for k, v in det.items() if k != 'data'}})
    regime_df = det["data"]
    sim = _full_simulation(ctx)
    trades = []
    for t in sim.get("trades") or []:
        entry_ts = ts_num(t.get("entry_ts"))
        if entry_ts <= 0:
            continue
        denom = float(t.get("entry_price", 0) or 0) * float(t.get("qty", 0) or 0)
        rmult = (float(t.get("net_pnl", 0) or 0) / denom) if denom > 0 else 0.0
        trades.append({"ts": entry_ts, "family": es, "r_multiple": rmult, "net_pnl": float(t.get("net_pnl", 0) or 0)})
    perf = asi_regime.strategy_regime_performance(trades, regime_df, min_sample=min_samples)
    cells = ((perf.get("performance") or {}).get(es) or {})
    detected = {str(k): int(v) for k, v in (det.get("regime_counts") or {}).items()}
    untested = []
    negative_cells = []
    for reg in required:
        c = cells.get(reg)
        if c is None or not c.get("published"):
            untested.append({"regime": reg, "reason": (c or {}).get("reason") or "no trades observed in this regime"})
        elif c.get("expectancy_r") is not None and c.get("expectancy_r") < 0:
            negative_cells.append({"regime": reg, **c})
    # any published cell with negative expectancy flags weakness
    for reg, c in cells.items():
        if reg in required:
            continue
        if c.get("published") and c.get("expectancy_r") is not None and c.get("expectancy_r") < 0:
            warnings.append(f"negative expectancy in additional regime {reg}: {c.get('expectancy_r')}")
    criteria.append(crit("regime_detection_available", True, f"method=vol_state, rows={det.get('rows')}, regimes={detected}"))
    criteria.append(crit("required_regimes_tested", len(untested) == 0,
                         "untested=" + ", ".join(u["regime"] for u in untested) if untested else "all required regimes have enough samples"))
    criteria.append(crit("no_negative_published_regime_cell", len(negative_cells) == 0,
                         f"negative_cells={[x['regime'] for x in negative_cells]}"))
    if negative_cells:
        reasons.append("negative expectancy in published regime cells: " + ", ".join(x["regime"] for x in negative_cells))
    if untested:
        reasons.append("INSUFFICIENT_REGIME_OBSERVATIONS: untested=" + ", ".join(u["regime"] for u in untested))
    # Explicitly list conditions that cannot be tested from daily OHLC bars
    unavailable = ["gap_open_events", "expiry_related_conditions", "high_frequency_liquidity_sessions"]
    warnings.append("conditions not observable with daily OHLC data: " + ", ".join(unavailable))
    if untested:
        status = "REQUIRES_REVIEW"
    elif negative_cells:
        status = "FAILED"
    else:
        status = "PASSED"
    return stage_result(status, criteria, reasons, warnings, metrics={
        "method": det.get("method"), "detected_regimes": detected, "regime_share": det.get("regime_share"),
        "min_sample": min_samples, "required_regimes": required,
        "performance_cells": cells, "published_cells": sum(1 for c in cells.values() if c.get("published")),
        "untested_regimes": untested, "conditions_not_observable": unavailable,
        "note": "point-in-time descriptive labels only; no market data was manufactured to fill gaps",
    })


# ───────────────────────── Stage 10 ─────────────────────────
def stage_10_engine_comparison(ctx: dict) -> dict:
    s = ctx.get("strategy") or {}
    cfg = ctx.get("config") or {}
    comp = ctx.get("comparison")
    criteria, reasons, warnings = [], [], []
    if not comp or not isinstance(comp, dict):
        return stage_result(
            "REQUIRES_REVIEW", [crit("independent_comparison_supplied", False, "no independent engine comparison evidence")],
            ["NO_INDEPENDENT_ENGINE_EVIDENCE: supply an approved independent-engine comparison for the same dataset and configuration"],
            metrics={"independent_engine": None},
        )
    indep = str(comp.get("independent_engine") or comp.get("engine") or "").lower()
    ok_engine = indep in ("nautilus_trader", "nautilus", "nautilus-trader")
    alpha = comp.get("alpha") or {}
    other = comp.get("independent") or comp.get("nautilus") or {}
    # dataset identity
    ds_id = str((ctx.get("dataset") or {}).get("dataset_id") or "")
    fp = str(ctx.get("dataset_fingerprint") or "")
    comp_ds = str(comp.get("dataset_id") or comp.get("dataset_fingerprint") or "")
    ok_ds = bool(comp_ds) and (comp_ds == ds_id or comp_ds == fp or (ds_id and comp_ds.startswith(ds_id[:16])))
    criteria.append(crit("comparison_uses_same_dataset", ok_ds, f"comparison={comp_ds}, run={ds_id or fp[:16]}"))
    if not ok_ds:
        reasons.append("independent comparison dataset does not match the validated dataset")
    # config identity
    params_hash = canonical_hash({"strategy": s.get("engine_strategy"), "params": s.get("params") or {}})
    comp_hash = str(comp.get("strategy_params_hash") or comp.get("config_hash") or "")
    ok_cfg = bool(comp_hash) and comp_hash == params_hash
    criteria.append(crit("comparison_uses_same_strategy_config", ok_cfg, f"comparison={comp_hash}, run={params_hash}"))
    if not ok_cfg:
        reasons.append("independent comparison configuration hash does not match the validated strategy configuration")
    # capital identity
    ok_cap = abs(float(comp.get("initial_capital", -1)) - float(cfg.get("initial_capital", 100000.0))) <= 0.01
    criteria.append(crit("comparison_uses_same_capital", ok_cap, f"comparison={comp.get('initial_capital')}, run={cfg.get('initial_capital')}"))
    if not ok_cap:
        reasons.append("independent comparison initial capital differs from validation capital")
    required_metrics = ("orders", "filled_orders", "positions", "gross_pnl", "net_pnl", "fees", "max_drawdown_pct", "trade_count")
    missing_alpha = [k for k in required_metrics if k not in alpha]
    missing_other = [k for k in required_metrics if k not in other]
    ok_metrics = not missing_alpha and not missing_other
    criteria.append(crit("comparison_metrics_present", ok_metrics, f"alpha_missing={missing_alpha}, independent_missing={missing_other}"))
    if not ok_metrics:
        reasons.append("comparison is missing required metrics")
    explained = comp.get("explanations") or comp.get("differences_explained") or []
    if isinstance(explained, str):
        explained = [explained]
    ok_explained = isinstance(explained, list) and len(explained) > 0 and all(isinstance(x, str) and len(x) > 8 for x in explained)
    criteria.append(crit("differences_explained", ok_explained, f"explanations={len(explained) if isinstance(explained, list) else 0}"))
    if not ok_explained:
        reasons.append("execution-model differences are not explained")
    # disclosed execution-model differences must not be hidden
    required_topics = ("execution", "fee", "slippage")
    joined = " ".join(explained).lower() if isinstance(explained, list) else ""
    topic_missing = [t for t in required_topics if t not in joined]
    warnings.append("comparison explanation topics not explicitly named: " + ", ".join(topic_missing)) if topic_missing else None
    rows = []
    unexplained = []
    for k in required_metrics:
        a = alpha.get(k); b = other.get(k)
        diffs = (a != b)
        rows.append({"metric": k, "alpha_engine": a, "independent_engine": b, "differs": diffs})
        if diffs and not ok_explained:
            unexplained.append(k)
    criteria.append(crit("no_unexplained_discrepancies", len(unexplained) == 0, f"unexplained={unexplained}"))
    if unexplained:
        reasons.append("unexplained metric discrepancies: " + ", ".join(unexplained))
    if not ok_engine:
        reasons.append(f"independent engine '{indep}' is not the approved NautilusTrader integration")
    criteria.insert(0, crit("approved_independent_engine", ok_engine, indep or "missing"))
    passed = all(c["passed"] for c in criteria)
    return stage_result("PASSED" if passed else "FAILED", criteria, reasons, warnings, metrics={
        "independent_engine": indep, "comparison_rows": rows,
        "explanations": explained if isinstance(explained, list) else [],
        "alpha_engine": alpha, "independent_result_metrics": other,
        "note": "agreement is not forced; documented execution-model differences are acceptable",
    })


# ───────────────────────── Stage 11 ─────────────────────────
def stage_11_ml(ctx: dict) -> dict:
    from .ml_validation import validate_ml

    s = ctx.get("strategy") or {}
    cfg = ctx.get("config") or {}
    bars = ctx.get("bars") or []
    if not s.get("uses_ml"):
        return stage_result(
            "PASSED", [crit("ml_applicable", True, "strategy does not use an ML model; stage not applicable")],
            warnings=["ML validation skipped: strategy is rule-based (uses_ml=false)"],
            metrics={"applicable": False, "skipped": True, "reason": "NOT_ML_BASED"},
        )
    criteria, reasons, warnings = [], [], []
    ml_cfg = dict(cfg.get("ml") or {})
    ml_cfg.setdefault("max_ece", float(cfg.get("max_ece", DEFAULT_GATES["max_ece"])))
    ml_cfg.setdefault("min_edge", float(cfg.get("min_ml_edge", DEFAULT_GATES["min_ml_edge"])))
    try:
        evidence = validate_ml(bars, ml_cfg, dataset_fingerprint=ctx.get("dataset_fingerprint") or "", strategy=s)
    except Exception as e:
        return stage_result("FAILED", [crit("ml_validation_executed", False, str(e))],
                            [f"ML validation failed to execute: {e}"], metrics={"applicable": True})
    for c in evidence.get("checks", []):
        criteria.append(dict(c))
    reasons.extend(evidence.get("reasons", []))
    warnings.extend(evidence.get("warnings", []))
    if evidence.get("status") == "BLOCKED":
        return stage_result("BLOCKED", criteria, reasons, warnings, metrics=evidence.get("metrics", {}))
    passed = evidence.get("status") == "PASSED" and all(c["passed"] for c in criteria)
    return stage_result("PASSED" if passed else "FAILED", criteria, reasons, warnings, metrics=evidence.get("metrics", {}))
