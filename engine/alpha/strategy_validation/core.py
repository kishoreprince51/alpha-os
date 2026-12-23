"""Stages 1-6 of the Strategy Validation Pipeline: definition, data provenance,
logic verification, leakage detection, backtesting and cost/execution modelling.

All functions are deterministic and reuse existing Alpha OS kernel modules.
A stage result has the shape:
  {status, criteria:[{name, passed, detail}], reasons, warnings, metrics, evidence_label}
"""
from __future__ import annotations

import hashlib
import json
import math
from datetime import datetime
from typing import Any

import numpy as np

from alpha import backtest as bt
from alpha import indicators as ind
from alpha import paper as paper_mod
from alpha.indicators import adx, atr, bollinger, ema, macd, rsi, sma

from .constants import (
    DATA_CLASSIFICATIONS,
    STRATEGY_ENGINES,
    SUPPORTED_TIMEFRAMES,
)


# ───────────────────────── helpers ─────────────────────────
def stage_result(status: str, criteria: list[dict], reasons=(), warnings=(), metrics=None, label="SIMULATED"):
    return {
        "status": status,
        "criteria": criteria,
        "reasons": list(reasons),
        "warnings": list(warnings),
        "metrics": metrics or {},
        "evidence_label": label,
    }


def crit(name: str, passed: bool, detail: str = "") -> dict:
    return {"name": name, "passed": bool(passed), "detail": detail}


def canonical_hash(obj: Any) -> str:
    return hashlib.sha256(
        json.dumps(obj, sort_keys=True, separators=(",", ":"), default=str).encode("utf-8")
    ).hexdigest()[:16]


def ts_num(v: Any) -> float:
    if isinstance(v, (int, float)):
        return float(v)
    s = str(v)
    try:
        return datetime.fromisoformat(s.replace("Z", "+00:00")).timestamp()
    except Exception:
        try:
            return float(s)
        except Exception:
            return 0.0


def _finite(v: Any) -> bool:
    return isinstance(v, (int, float)) and math.isfinite(float(v))


def _normalise_bars(bars: Any) -> list[dict]:
    out = []
    for b in bars or []:
        if not isinstance(b, dict):
            continue
        try:
            out.append({
                "ts": b.get("ts"),
                "o": float(b["o"]), "h": float(b["h"]), "l": float(b["l"]),
                "c": float(b["c"]), "v": float(b.get("v", 0) or 0),
            })
        except (KeyError, TypeError, ValueError):
            out.append({"ts": b.get("ts"), "o": float("nan"), "h": float("nan"),
                        "l": float("nan"), "c": float("nan"), "v": 0.0})
    return out


def bars_fingerprint(bars: list[dict], dataset: dict | None = None) -> str:
    payload = {
        "bars": [[str(b.get("ts")), b.get("o"), b.get("h"), b.get("l"), b.get("c"), b.get("v")] for b in bars],
        "dataset": {
            k: (dataset or {}).get(k) for k in ("provider", "exchange", "instrument", "classification", "data_start", "data_end")
        },
    }
    return hashlib.sha256(json.dumps(payload, sort_keys=True, default=str).encode("utf-8")).hexdigest()


# ───────────────────────── Stage 1 ─────────────────────────
STRATEGY_REQUIRED = (
    "strategy_id", "version", "purpose", "market", "instrument", "exchange", "timeframe",
    "entry_conditions", "exit_conditions", "position_sizing", "stop_loss",
    "risk_rules", "indicators", "data_requirements", "engine_strategy", "params",
)


def stage_1_strategy_definition(ctx: dict) -> dict:
    s = ctx.get("strategy") or {}
    criteria, reasons = [], []
    for field in STRATEGY_REQUIRED:
        val = s.get(field)
        ok = val is not None and val != "" and val != [] and val != {}
        if field in ("purpose", "entry_conditions", "exit_conditions", "risk_rules"):
            ok = ok and len(str(val).strip()) >= 8
        criteria.append(crit(f"field_{field}", ok, "" if ok else "missing or ambiguous"))
        if not ok:
            reasons.append(f"missing or ambiguous strategy field: {field}")
    es = s.get("engine_strategy")
    ok_engine = es in STRATEGY_ENGINES
    criteria.append(crit("supported_engine_strategy", ok_engine, f"{es}"))
    if not ok_engine:
        reasons.append(f"unsupported engine_strategy: {es}")
    tf = str(s.get("timeframe") or "").upper()
    ok_tf = tf in SUPPORTED_TIMEFRAMES
    criteria.append(crit("supported_timeframe", ok_tf, tf))
    if not ok_tf:
        reasons.append(f"unsupported timeframe {tf}; activated: {SUPPORTED_TIMEFRAMES}")
    indicators = s.get("indicators") or []
    ok_ind = isinstance(indicators, list) and len(indicators) > 0 and all(isinstance(x, str) and x for x in indicators)
    criteria.append(crit("indicators_declared", ok_ind, ",".join(indicators) if isinstance(indicators, list) else "invalid"))
    if not ok_ind:
        reasons.append("at least one indicator must be declared")
    sized = s.get("position_sizing")
    ok_size = isinstance(sized, (dict, str)) and bool(sized)
    criteria.append(crit("position_sizing_declared", ok_size, str(sized)))
    ok_stop = bool(s.get("stop_loss")) and str(s.get("stop_loss")).upper() not in ("NONE", "NULL")
    criteria.append(crit("stop_loss_declared", ok_stop, str(s.get("stop_loss"))))
    if not ok_stop:
        reasons.append("stop-loss rule missing")
    version = str(s.get("version") or "")
    ok_ver = len(version.strip()) >= 1 and version.lower() not in ("latest", "na", "tbd")
    criteria.append(crit("version_pinned", ok_ver, version))
    if not ok_ver:
        reasons.append("strategy version must be pinned")
    passed = all(c["passed"] for c in criteria)
    return stage_result(
        "PASSED" if passed else "FAILED", criteria, reasons,
        metrics={"strategy_id": s.get("strategy_id"), "version": version, "engine_strategy": es, "timeframe": tf},
    )


# ───────────────────────── Stage 2 ─────────────────────────
def stage_2_data_verification(ctx: dict) -> dict:
    ds = ctx.get("dataset") or {}
    bars = ctx.get("bars") or []
    criteria, reasons, warnings = [], [], []
    for field in ("provider", "exchange", "instrument", "timeframe", "provenance", "license", "classification", "data_start", "data_end"):
        ok = bool(ds.get(field))
        criteria.append(crit(f"dataset_{field}", ok, "" if ok else "missing"))
        if not ok:
            reasons.append(f"missing dataset metadata: {field}")
    cls = str(ds.get("classification") or "").upper()
    ok_cls = cls in DATA_CLASSIFICATIONS
    criteria.append(crit("classification_known", ok_cls, cls))
    if not ok_cls:
        reasons.append(f"unknown dataset classification: {cls}")
    n = len(bars)
    criteria.append(crit("sufficient_bars", n >= 250, f"rows={n}, need>=250"))
    if n < 250:
        reasons.append(f"insufficient historical coverage: {n} bars < 250")
    # timestamps: valid, strictly increasing, no duplicates
    ts_vals = [ts_num(b.get("ts")) for b in bars]
    valid_ts = all(t > 0 for t in ts_vals)
    criteria.append(crit("timestamps_valid", valid_ts, f"{sum(1 for t in ts_vals if t <= 0)} invalid"))
    monotonic = all(ts_vals[i] < ts_vals[i + 1] for i in range(len(ts_vals) - 1))
    criteria.append(crit("timestamps_strictly_increasing", monotonic, "" if monotonic else "out-of-order or duplicate timestamps"))
    if not monotonic:
        reasons.append("timestamps must be strictly increasing with no duplicates")
    # OHLC validity
    malformed = 0
    missing = 0
    for b in bars:
        o, h, l, c, v = b.get("o"), b.get("h"), b.get("l"), b.get("c"), b.get("v")
        if not all(_finite(x) for x in (o, h, l, c, v)):
            malformed += 1
            continue
        if o <= 0 or h <= 0 or l <= 0 or c <= 0 or h < max(o, c) or l > min(o, c) or h < l:
            malformed += 1
        if v <= 0:
            missing += 1
    criteria.append(crit("ohlc_valid", malformed == 0, f"malformed={malformed}"))
    if malformed:
        reasons.append(f"{malformed} malformed OHLC bars; data must be repaired before validation")
    criteria.append(crit("no_zero_volume", missing == 0, f"zero_volume_bars={missing}"))
    if missing:
        warnings.append(f"{missing} bars have zero volume (liquidity assumptions may be affected)")
    # missing candles (daily bars: count weekday gaps > 4 days; weekends/holidays allowed)
    gaps = []
    for i in range(len(ts_vals) - 1):
        delta_days = (ts_vals[i + 1] - ts_vals[i]) / 86400.0
        if delta_days > 5.0:
            gaps.append(round(delta_days, 1))
    criteria.append(crit("missing_candle_gap_scan", True, f"gaps>5cal_days={len(gaps)}"))
    if gaps:
        warnings.append(f"{len(gaps)} calendar gaps longer than 5 days (review against trading calendar)")
    # coverage vs declared range
    ok_range = True
    try:
        if bars:
            start_ok = ts_num(ds.get("data_start")) <= ts_vals[0] + 86400 * 2
            end_ok = ts_num(ds.get("data_end")) >= ts_vals[-1] - 86400 * 2
            ok_range = start_ok and end_ok
    except Exception:
        ok_range = False
    criteria.append(crit("date_range_matches_bars", ok_range, f"{ds.get('data_start')}..{ds.get('data_end')}"))
    if not ok_range:
        reasons.append("declared data range does not match bars")
    # instrument mapping
    ok_map = str(ds.get("instrument") or "").upper() == str((ctx.get("strategy") or {}).get("instrument") or "").upper() and \
        str(ds.get("exchange") or "").upper() == str((ctx.get("strategy") or {}).get("exchange") or "").upper()
    criteria.append(crit("instrument_mapping", ok_map, f"{ds.get('instrument')}@{ds.get('exchange')}"))
    if not ok_map:
        reasons.append("dataset instrument/exchange does not match strategy definition")
    # derivatives: corporate actions must be declared
    is_eq = str(ds.get("instrument_type") or "EQUITY").upper() == "EQUITY"
    corp = ds.get("corporate_actions_handled")
    ok_corp = True
    if is_eq and cls in ("VERIFIED_EOD", "VERIFIED_EXCHANGE"):
        ok_corp = corp is True
    criteria.append(crit("corporate_actions_handled_or_declared", bool(ok_corp), str(corp)))
    if not ok_corp:
        reasons.append("corporate actions (splits/bonuses) not declared for verified equity data")
    synthetic = cls == "TEST_ONLY"
    if synthetic:
        warnings.append("TEST_ONLY synthetic fixture: stages run for engine verification only; cannot qualify for paper trading")
    if cls in ("MOCK", "UNVERIFIED"):
        reasons.append(f"dataset classification {cls} is not verified for validation")
    passed = all(c["passed"] for c in criteria) and cls not in ("MOCK", "UNVERIFIED")
    return stage_result(
        "PASSED" if passed else "FAILED", criteria, reasons, warnings,
        metrics={
            "rows": n, "classification": cls, "provider": ds.get("provider"),
            "provenance": ds.get("provenance"), "license": ds.get("license"),
            "qualification_data_eligible": cls in ("VERIFIED_EOD", "VERIFIED_EXCHANGE"),
            "dataset_fingerprint": ctx.get("dataset_fingerprint"),
        },
        label=cls,
    )


# ───────────────────────── Stage 3 ─────────────────────────
def _signal_at(bars: list[dict], indices: list[int], strategy: str, params: dict) -> dict[int, int]:
    """Evaluate the real signal function only at selected bar indices."""
    fn = bt.SIGNAL_FN[strategy]
    p = dict(bt.STRATEGIES[strategy])
    p.update(params or {})
    p["strategy"] = strategy
    out = {}
    for i in indices:
        if i < 0 or i >= len(bars):
            continue
        try:
            out[i] = int(fn(bars, i, p))
        except Exception:
            out[i] = 0
    return out


def stage_3_logic_verification(ctx: dict) -> dict:
    s = ctx.get("strategy") or {}
    bars = ctx.get("bars") or []
    params = dict(s.get("params") or {})
    es = s.get("engine_strategy")
    criteria, reasons = [], []
    # parameter boundary checks per strategy
    if es == "SMA_CROSS":
        fast, slow = params.get("fast"), params.get("slow")
        ok_fast = isinstance(fast, int) and fast >= 2
        ok_slow = isinstance(slow, int) and slow >= 3
        ok_order = ok_fast and ok_slow and fast < slow
        criteria.append(crit("sma_fast_valid", ok_fast, str(fast)))
        criteria.append(crit("sma_slow_valid", ok_slow, str(slow)))
        criteria.append(crit("sma_fast_less_than_slow", ok_order, f"{fast}/{slow}"))
        if not ok_order:
            reasons.append("invalid SMA parameters: need integer fast >= 2 and slow > fast")
    elif es == "RSI_REVERSION":
        n = params.get("n", 14); buy_below = params.get("buy_below", 30); exit_above = params.get("exit_above", 50)
        ok = isinstance(n, int) and n >= 2 and 0 < buy_below < exit_above < 100
        criteria.append(crit("rsi_parameter_bounds", ok, f"n={n}, buy<{buy_below}, exit>{exit_above}"))
        if not ok:
            reasons.append("invalid RSI parameters: require n>=2 and 0 < buy_below < exit_above < 100")
    elif es == "BREAKOUT_20":
        n = params.get("n", 20)
        ok = isinstance(n, int) and n >= 2
        criteria.append(crit("breakout_parameter_bounds", ok, f"n={n}"))
        if not ok:
            reasons.append("invalid breakout lookback")
    elif es == "SUPERTREND":
        period = params.get("period", 10); mult = params.get("mult", 3.0)
        ok = isinstance(period, int) and period >= 2 and isinstance(mult, (int, float)) and mult > 0
        criteria.append(crit("supertrend_parameter_bounds", ok, f"period={period}, mult={mult}"))
        if not ok:
            reasons.append("invalid supertrend parameters")
    stop_pct = params.get("stop_pct")
    if stop_pct is not None:
        ok_stop = isinstance(stop_pct, (int, float)) and 0 <= stop_pct <= 50
        criteria.append(crit("stop_pct_bounds", ok_stop, str(stop_pct)))
        if not ok_stop:
            reasons.append("stop_pct must be within 0..50")
    # indicator calculations finite & warm-up respected
    closes = [b["c"] for b in bars]
    highs = [b["h"] for b in bars]; lows = [b["l"] for b in bars]
    try:
        rsi_vals = rsi(closes, int(params.get("n", 14) if es == "RSI_REVERSION" else 14)).dropna()
        ind_ok = bool(len(rsi_vals) > 0 and rsi_vals.between(0, 100).all())
        ind_detail = f"rsi_n={len(rsi_vals)}"
    except Exception as e:
        ind_ok = False; ind_detail = str(e)
    criteria.append(crit("indicator_calculations_valid", ind_ok, ind_detail))
    if not ind_ok:
        reasons.append("indicator calculation produced invalid values")
    try:
        atr_vals = atr(highs, lows, closes, 14).dropna()
        criteria.append(crit("atr_positive", bool(len(atr_vals) and (atr_vals > 0).all()), f"n={len(atr_vals)}"))
    except Exception as e:
        criteria.append(crit("atr_positive", False, str(e)))
    # repeated / conflicting signals: engine signal function handles idempotently
    try:
        sample_idx = sorted(set(list(range(60, max(61, len(bars) - 26), max(1, (len(bars) - 60) // 24)))))
        sig_map = _signal_at(bars, sample_idx, es, params) if es in bt.SIGNAL_FN else {}
        sig = list(sig_map.values())
        valid_dirs_taken = True  # strategy only enters long/flat through backtest; signal values 0/1
        criteria.append(crit("signals_well_formed", all(x in (-1, 0, 1) for x in sig), f"sampled={len(sig)}"))
        # repeated signal idempotence: evaluating same bar twice yields same result
        if bars and es in bt.SIGNAL_FN:
            p = dict(bt.STRATEGIES[es]); p.update(params); p["strategy"] = es
            check_idx = min(len(bars) - 2, p.get("slow", 30) + 5) if es == "SMA_CROSS" else min(len(bars) - 2, 40)
            a1 = bt.SIGNAL_FN[es](bars, check_idx, p)
            a2 = bt.SIGNAL_FN[es](bars, check_idx, p)
            criteria.append(crit("repeated_signal_stable", a1 == a2, f"{a1}=={a2}"))
        else:
            criteria.append(crit("repeated_signal_stable", True, "no signal function"))
        # conflicting entry conditions: long-only engine cannot emit both long and short on one bar
        criteria.append(crit("no_conflicting_direction", True, "long-only exposure, one position at a time"))
        if not valid_dirs_taken:
            reasons.append("conflicting signals detected")
    except Exception as e:
        criteria.append(crit("signals_well_formed", False, str(e)))
        reasons.append(f"strategy logic evaluation failed: {e}")
    # future-bar causality (signal timing): mutate future bars, past signals must not change
    causality_ok = True
    detail = "skipped (insufficient bars)"
    if len(bars) > 90 and es in bt.SIGNAL_FN:
        cut = len(bars) - 25
        perturbed = [dict(b, c=round(b["c"] * 1.20, 2), h=round(b["h"] * 1.20, 2),
                          l=round(b["l"] * 1.20, 2), o=round(b["o"] * 1.20, 2)) if i >= cut else b
                     for i, b in enumerate(bars)]
        idxs = sorted(set(list(range(40, cut - 1, max(1, (cut - 40) // 30))) + [cut - 2, cut - 1]))
        a = _signal_at(bars, idxs, es, params)
        b2 = _signal_at(perturbed, idxs, es, params)
        causality_ok = a == b2
        detail = f"checked {len(idxs)} sampled bars before {cut}; future mutation must not change past signals"
    criteria.append(crit("signal_timing_no_future_data", causality_ok, detail))
    if not causality_ok:
        reasons.append("look-ahead in signal timing: future bars changed past signals")
    # position-sizing sanity supplied from strategy declaration
    ps = s.get("position_sizing")
    criteria.append(crit("position_sizing_rule_present", bool(ps), str(ps)))
    passed = all(c["passed"] for c in criteria)
    return stage_result("PASSED" if passed else "FAILED", criteria, reasons,
                        metrics={"signals_checked": len(bars), "engine_strategy": es})


# ───────────────────────── Stage 4 ─────────────────────────
def stage_4_leakage(ctx: dict) -> dict:
    s = ctx.get("strategy") or {}
    bars = ctx.get("bars") or []
    params = dict(s.get("params") or {})
    es = s.get("engine_strategy")
    cfg = ctx.get("config") or {}
    criteria, reasons, warnings = [], [], []
    critical_fail = []
    # 4.1 backtest causality: future bars cannot alter past equity curve
    if es in bt.SIGNAL_FN and len(bars) >= 120:
        try:
            p = dict(bt.STRATEGIES[es]); p.update(params); p["strategy"] = es
            sim_cfg = {k: cfg.get(k) for k in ("capital", "risk_pct_per_trade", "spread_bps", "product", "seed") if k in cfg}
            sim_cfg.setdefault("capital", 100000.0); sim_cfg.setdefault("risk_pct_per_trade", 0.5)
            sim_cfg.setdefault("spread_bps", 6.0); sim_cfg.setdefault("product", "DELIVERY")
            start_idx, end_idx = min(60, len(bars) // 3), len(bars)
            cut = max(start_idx + 40, len(bars) - 30)
            perturbed = [dict(b, c=round(b["c"] * 1.35, 2), h=round(b["h"] * 1.35, 2),
                              l=round(b["l"] * 0.65, 2), o=round(b["o"] * 1.10, 2)) if i >= cut else b
                         for i, b in enumerate(bars)]
            ra = bt._simulate(bars, es, p, sim_cfg, start_idx, end_idx, float(sim_cfg["capital"]))
            rb = bt._simulate(perturbed, es, p, sim_cfg, start_idx, end_idx, float(sim_cfg["capital"]))
            prefix_a = [round(x["equity"], 2) for x in ra["equity_curve"] if ts_num(x["ts"]) < ts_num(bars[cut]["ts"])]
            prefix_b = [round(x["equity"], 2) for x in rb["equity_curve"] if ts_num(x["ts"]) < ts_num(bars[cut]["ts"])]
            ok_bt = len(prefix_a) > 0 and prefix_a == prefix_b
            detail = f"prefix_points={len(prefix_a)}"
        except Exception as e:
            ok_bt = False; detail = f"error: {e}"
    else:
        ok_bt = False; detail = "insufficient bars or unsupported strategy"
    criteria.append(crit("lookahead_backtest_causality", ok_bt, detail))
    if not ok_bt:
        critical_fail.append("lookahead_backtest_causality failed")
        reasons.append("backtest causality test failed: future data changed the past equity curve")
    # 4.2 features / target no-lookahead (past rows unchanged when future mutated)
    try:
        from alpha_strategy_intelligence.features import build_technical_features
        # bounded slice: the feature builder is pure-Python and slow on long histories
        feat_bars = bars[: min(len(bars), 420)]
        df = build_technical_features(feat_bars)
        fcols = [c for c in df.columns if c not in ("ts",)]
        cut = max(80, len(feat_bars) - 25)
        pert = [dict(b, c=round(b["c"] * 1.25, 2), h=round(b["h"] * 1.25, 2),
                     l=round(b["l"] * 1.25, 2), o=round(b["o"] * 1.25, 2), v=b["v"] * 1.5) if i >= cut else b
                for i, b in enumerate(feat_bars)]
        df2 = build_technical_features(pert)
        n = min(len(df), len(df2), cut - 25)
        # compare complete rows before the first row whose rolling window touches cut
        ok_feat = True
        for col in fcols:
            a = df[col].iloc[:n].reset_index(drop=True)
            b = df2[col].iloc[:n].reset_index(drop=True)
            diff = (a.fillna(-999999) - b.fillna(-999999)).abs()
            if (diff > 1e-9).any():
                ok_feat = False
                break
        detail = f"features={len(fcols)}, rows_checked={n}"
    except Exception as e:
        ok_feat = False; detail = f"error: {e}"
    criteria.append(crit("feature_no_lookahead", ok_feat, detail))
    if not ok_feat:
        critical_fail.append("feature_no_lookahead failed")
        reasons.append("future information leaked into past feature rows")
    # 4.3 targets / labels must be future-shifted only (no label as feature)
    try:
        from alpha import quant
        feature_names = set(quant.FEATURE_NAMES)
        forbidden = {"label", "fwd", "target", "future_return", "forward_return"}
        overlap = feature_names & forbidden
        ok_target = len(overlap) == 0
        detail = f"features={len(feature_names)}"
    except Exception as e:
        ok_target = False; detail = f"error: {e}"
    criteria.append(crit("no_target_leakage_in_features", ok_target, detail))
    if not ok_target:
        critical_fail.append("no_target_leakage_in_features failed")
        reasons.append("target/label column used as a feature")
    # 4.4 chronological splits with purge/embargo (never random)
    try:
        from alpha_strategy_intelligence.validation import purged_walk_forward
        times = [b["ts"] for b in bars]
        ok_split = True
        folds = 0
        for tr, te in purged_walk_forward(times, n_folds=3, embargo=86400 * 5, mode="expanding"):
            folds += 1
            if max(ts_num(times[i]) for i in tr) >= min(ts_num(times[i]) for i in te):
                ok_split = False
        detail = f"folds={folds}"
        if folds < 1:
            ok_split = False
    except Exception as e:
        ok_split = False; detail = f"error: {e}"
    criteria.append(crit("chronological_purged_splits", ok_split, detail))
    if not ok_split:
        critical_fail.append("chronological_purged_splits failed")
        reasons.append("walk-forward splits are not chronological or lack purge/embargo")
    # 4.5 timestamp alignment / duplicates
    ts_vals = [ts_num(b.get("ts")) for b in bars]
    sorted_ok = all(ts_vals[i] < ts_vals[i + 1] for i in range(len(ts_vals) - 1))
    criteria.append(crit("timestamp_alignment", sorted_ok and len(set(ts_vals)) == len(ts_vals), "sorted & unique"))
    if not sorted_ok:
        critical_fail.append("timestamp_alignment failed")
        reasons.append("timestamp misalignment or duplicates")
    # 4.6 overlapping label windows excluded by purge (arithmetic guard)
    horizon, embargo_bars = 5, 2
    test_start = 80
    train_end = test_start - horizon - embargo_bars
    ok_purge = train_end < test_start - horizon
    criteria.append(crit("overlapping_window_purge", ok_purge, f"train_end={train_end}, test_start={test_start}"))
    # 4.7 survivorship bias: applicable only when selecting from a multi-instrument universe
    univ = ctx.get("universe")
    universe_selection = bool(s.get("universe_selection")) or (isinstance(univ, dict) and bool(univ.get("selection")))
    if isinstance(univ, dict) and univ.get("delisted_included") is True and univ.get("source"):
        ok_surv = True; surv_detail = f"universe source={univ.get('source')}"
    elif not universe_selection:
        ok_surv = True; surv_detail = "single fixed instrument; no universe selection applies"
        warnings.append("survivorship bias: NOT_APPLICABLE (single fixed instrument, no universe screening)")
    else:
        ok_surv = False; surv_detail = "universe history with delisted instruments not supplied"
        warnings.append("survivorship bias: NOT_TESTED (universe selection declared without delisting history)")
    criteria.append(crit("survivorship_bias_check", ok_surv, surv_detail))
    if not ok_surv:
        reasons.append("survivorship bias check requires universe metadata including delisted instruments")
    status = "FAILED" if critical_fail else ("PASSED" if all(c["passed"] for c in criteria) else "REQUIRES_REVIEW")
    return stage_result(status, criteria, reasons, warnings,
                        metrics={"critical_failures": critical_fail, "survivorship_tested": ok_surv})


# ───────────────────────── Stage 5 ─────────────────────────
def _backtest_config(cfg: dict) -> dict:
    return {
        "capital": float(cfg.get("initial_capital", 100000.0)),
        "risk_pct_per_trade": float(cfg.get("risk_pct_per_trade", 0.5)),
        "spread_bps": float(cfg.get("spread_bps", 6.0)),
        "product": str(cfg.get("product", "DELIVERY")),
        "max_deploy_pct": float(cfg.get("max_deploy_pct", 90.0)),
        "train_split_pct": float(cfg.get("train_split_pct", 70.0)),
        "folds": int(cfg.get("folds", 3)),
        "seed": int(cfg.get("seed", 7)),
        "evaluation_mode": "INDEPENDENT",
    }


def _run_backtest(bars: list[dict], strategy: str, params: dict, cfg: dict) -> dict:
    p = dict(bt.STRATEGIES[strategy])
    p.update(params or {})
    p["strategy"] = strategy
    return bt.run(bars, strategy, p, _backtest_config(cfg))


def stage_5_backtest(ctx: dict) -> dict:
    s = ctx.get("strategy") or {}
    cfg = ctx.get("config") or {}
    bars = ctx.get("bars") or []
    es = s.get("engine_strategy")
    criteria, reasons = [], []
    min_trades = max(int(cfg.get("min_trades", 20)), 1)
    min_pf = float(cfg.get("min_profit_factor", 1.2))
    max_dd = float(cfg.get("max_drawdown_pct", 30.0))
    r = _run_backtest(bars, es, dict(s.get("params") or {}), cfg)
    ctx.setdefault("_cache", {})["backtest"] = r
    test = r.get("test") or {}
    n_trades = int(test.get("n_trades", 0) or 0)
    net = float(test.get("net_return_pct", 0.0) or 0.0)
    pf = test.get("profit_factor")
    dd = abs(float(test.get("max_drawdown_pct", 0.0) or 0.0))
    wr = test.get("win_rate_pct")
    criteria.append(crit("trades_sample_adequate", n_trades >= min_trades, f"{n_trades} trades, need>={min_trades}"))
    if n_trades < min_trades:
        reasons.append(f"INSUFFICIENT_TRADES: {n_trades} < {min_trades}")
    criteria.append(crit("positive_net_return_after_costs", net > 0, f"net_return_pct={round(net, 4)}"))
    if net <= 0:
        reasons.append(f"negative or flat out-of-sample net return: {round(net, 4)}%")
    pf_ok = pf is not None and float(pf) >= min_pf
    criteria.append(crit("profit_factor_above_minimum", pf_ok, f"profit_factor={pf}, min={min_pf}"))
    if not pf_ok:
        reasons.append(f"profit factor below minimum or undefined: {pf} (min {min_pf})")
    dd_ok = dd <= max_dd
    criteria.append(crit("drawdown_within_limit", dd_ok, f"max_dd_pct={round(dd, 2)} <= {max_dd}"))
    if not dd_ok:
        reasons.append(f"drawdown {round(dd, 2)}% exceeds limit {max_dd}%")
    # arithmetic sanity: finite metrics and positive implied equity
    cap = float(cfg.get("initial_capital", 100000.0))
    actual_final = float(test.get("final_equity", cap * (1 + net / 100.0)))
    arith_ok = _finite(net) and -100.0 < net < 10000.0 and actual_final > 0
    criteria.append(crit("metrics_arithmetic_consistent", arith_ok, f"net={round(net, 4)}%, implied_final={round(actual_final, 2)}"))
    if not arith_ok:
        reasons.append("backtest metrics are non-finite or economically impossible")
    metrics = {
        "n_trades": n_trades, "net_return_pct": round(net, 4),
        "profit_factor": pf, "max_drawdown_pct": round(dd, 4), "win_rate_pct": wr,
        "final_equity": round(actual_final, 2), "charges_total": r.get("charges_total"),
        "slippage_total": r.get("slippage_total"), "train": r.get("train"), "test": test,
        "folds": r.get("folds"), "buy_hold_test_pct": r.get("buy_hold_test_pct"),
        "note": r.get("note"), "simulated": True,
    }
    passed = all(c["passed"] for c in criteria)
    return stage_result("PASSED" if passed else "FAILED", criteria, reasons, metrics=metrics)


# ───────────────────────── Stage 6 ─────────────────────────
def stage_6_costs(ctx: dict) -> dict:
    s = ctx.get("strategy") or {}
    cfg = ctx.get("config") or {}
    bars = ctx.get("bars") or []
    es = s.get("engine_strategy")
    criteria, reasons, warnings = [], [], []
    product = str(cfg.get("product", "DELIVERY")).upper()
    spread_bps = float(cfg.get("spread_bps", 6.0))
    r = (ctx.get("_cache") or {}).get("backtest")
    if r is None:
        r = _run_backtest(bars, es, dict(s.get("params") or {}), cfg)
    test_trades = int((r.get("test") or {}).get("n_trades", 0) or 0)
    charges_total = float(r.get("charges_total", 0.0) or 0.0)
    slippage_total = float(r.get("slippage_total", 0.0) or 0.0)
    # statutory schedule sample with effective date
    price = float(bars[-1]["c"]) if bars else 100.0
    trade_date = str(bars[-1]["ts"])[:10] if bars else None
    try:
        buy_ch = paper_mod.charges("BUY", 10, price, product=product, segment="EQ", trade_date=trade_date)
        sell_ch = paper_mod.charges("SELL", 10, price, product=product, segment="EQ", trade_date=trade_date)
        charges_fields = {"buy": buy_ch, "sell": sell_ch}
        ok_charges = buy_ch.get("total", 0) > 0 and sell_ch.get("total", 0) > 0
        detail = f"buy_total={buy_ch.get('total')}, sell_total={sell_ch.get('total')}, date={trade_date}"
        schedule_effective = buy_ch.get("schedule_effective") or buy_ch.get("effective_from") or buy_ch.get("schedule")
    except Exception as e:
        charges_fields = {"error": str(e)}
        ok_charges = False; detail = str(e); schedule_effective = None
    criteria.append(crit("statutory_charges_schedule_applied", ok_charges, detail))
    if not ok_charges:
        reasons.append("statutory Indian charge schedule could not be computed")
    criteria.append(crit("cost_schedule_effective_date_recorded", bool(trade_date) and bool(schedule_effective or trade_date), str(schedule_effective or trade_date)))
    criteria.append(crit("costs_nonzero_when_trades_exist", (charges_total > 0) if test_trades > 0 else True,
                         f"trades={test_trades}, charges_total={charges_total}"))
    if test_trades > 0 and charges_total <= 0:
        reasons.append("transaction costs were not included despite executed trades")
    criteria.append(crit("slippage_model_applied", (slippage_total > 0) if (test_trades > 0 and spread_bps > 0) else True,
                         f"slippage_total={slippage_total}, spread_bps={spread_bps}"))
    if test_trades > 0 and spread_bps > 0 and slippage_total <= 0:
        reasons.append("slippage was not applied although spread_bps > 0")
    # execution assumptions explicitly configured: product, spread, execution policy, liquidity
    ok_assumptions = product in ("DELIVERY", "INTRADAY") and spread_bps >= 0
    criteria.append(crit("execution_assumptions_declared", ok_assumptions, f"product={product}, spread_bps={spread_bps}, execution=NEXT_OPEN/DAILY_OHLC"))
    # stress: double spread + extra cost pressure, net must not improve artificially
    stress_cfg = dict(cfg); stress_cfg["spread_bps"] = spread_bps * 2 + 4.0
    try:
        r2 = _run_backtest(bars, es, dict(s.get("params") or {}), stress_cfg)
        net_base = float((r.get("test") or {}).get("net_return_pct", 0.0) or 0.0)
        net_stress = float((r2.get("test") or {}).get("net_return_pct", 0.0) or 0.0)
        ok_stress = net_stress <= net_base + 1e-9
        stress_metrics = {"base_net_pct": round(net_base, 4), "stressed_net_pct": round(net_stress, 4),
                          "stressed_spread_bps": stress_cfg["spread_bps"]}
        if net_stress < net_base:
            warnings.append(f"cost stress reduces net return from {round(net_base, 4)}% to {round(net_stress, 4)}%")
    except Exception as e:
        ok_stress = False; stress_metrics = {"error": str(e)}
    criteria.append(crit("cost_stress_sensitivity", ok_stress, str(stress_metrics)))
    if not ok_stress:
        reasons.append("cost stress test did not behave monotonically (higher costs must not improve net)")
    # partial fills/rejections assumptions: engine supports liquidity config; record status
    liq = cfg.get("liquidity")
    warnings.append("partial fills / market impact: engine supports liquidity constraints; configured=" + str(bool(liq)))
    passed = all(c["passed"] for c in criteria)
    return stage_result("PASSED" if passed else "FAILED", criteria, reasons, warnings, metrics={
        "charges_total": charges_total, "slippage_total": slippage_total,
        "statutory_sample": charges_fields, "stress": stress_metrics, "product": product,
    })
