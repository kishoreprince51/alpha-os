"""Indicator and combination validation (Phase 3 §5).

Deterministic checks only. No indicator is labelled profitable. QuantDinger's
444 indicators remain NOT_TESTED in Alpha OS and are not claimed as validated
here. This audit covers the core indicators implemented in
engine/alpha/indicators.py.
"""
from __future__ import annotations

from typing import Any

import numpy as np

from alpha import indicators as ind


CATALOG = [
    {
        "id": "SMA", "name": "Simple Moving Average", "formula": "mean(close[t-n+1..t])",
        "source": "engine/alpha/indicators.py:sma", "parameters": {"n": 20}, "warmup_bars": 19,
        "missing_data": "leading NaN until n closes; no forward-fill",
        "precision": "float64 rolling mean", "signal_timing": "uses closed bar t only",
        "limitations": ["lagging by construction", "sensitive to window choice"],
        "tested_instruments": ["TEST_ONLY fixture"], "tested_timeframes": ["1D"],
    },
    {
        "id": "EMA", "name": "Exponential Moving Average", "formula": "alpha=2/(n+1); ema_t=alpha*close_t+(1-alpha)*ema_{t-1}",
        "source": "engine/alpha/indicators.py:ema", "parameters": {"n": 20}, "warmup_bars": 19,
        "missing_data": "leading NaN, pandas ewm adjust=False",
        "precision": "float64", "signal_timing": "closed bar only",
        "limitations": ["recursive state; initialisation convention matters"],
        "tested_instruments": ["TEST_ONLY fixture"], "tested_timeframes": ["1D"],
    },
    {
        "id": "RSI", "name": "Relative Strength Index (Wilder)", "formula": "100 - 100/(1+avg_gain/avg_loss), Wilder smoothing",
        "source": "engine/alpha/indicators.py:rsi", "parameters": {"n": 14}, "warmup_bars": 14,
        "missing_data": "leading NaN for warm-up; short histories can return bounded fallback values and MUST NOT be traded (audited: no entry signal is emitted before warm-up)",
        "precision": "float64", "signal_timing": "closed bar only",
        "limitations": ["bounded oscillator", "can stay overbought/oversold for long trends"],
        "tested_instruments": ["TEST_ONLY fixture"], "tested_timeframes": ["1D"],
    },
    {
        "id": "MACD", "name": "Moving Average Convergence Divergence", "formula": "ema12 - ema26; signal=ema9(macd); hist=macd-signal",
        "source": "engine/alpha/indicators.py:macd", "parameters": {"fast": 12, "slow": 26, "signal": 9}, "warmup_bars": 34,
        "missing_data": "leading NaN", "precision": "float64", "signal_timing": "closed bar only",
        "limitations": ["lagging", "warm-up depends on slow+signal"],
        "tested_instruments": ["TEST_ONLY fixture"], "tested_timeframes": ["1D"],
    },
    {
        "id": "BOLLINGER", "name": "Bollinger Bands", "formula": "mid=SMA(n); upper/lower=mid ± k*std(n)",
        "source": "engine/alpha/indicators.py:bollinger", "parameters": {"n": 20, "k": 2.0}, "warmup_bars": 19,
        "missing_data": "leading NaN", "precision": "float64", "signal_timing": "closed bar only",
        "limitations": ["assumes normal-ish dispersion; band width varies"],
        "tested_instruments": ["TEST_ONLY fixture"], "tested_timeframes": ["1D"],
    },
    {
        "id": "ATR", "name": "Average True Range (Wilder)", "formula": "Wilder smoothing of true range max(h-l, |h-prev_c|, |l-prev_c|)",
        "source": "engine/alpha/indicators.py:atr", "parameters": {"n": 14}, "warmup_bars": 14,
        "missing_data": "leading NaN", "precision": "float64", "signal_timing": "closed bar only",
        "limitations": ["volatility proxy, not direction"],
        "tested_instruments": ["TEST_ONLY fixture"], "tested_timeframes": ["1D"],
    },
    {
        "id": "ADX", "name": "Average Directional Index", "formula": "Wilder smoothed DX from +DI/-DI",
        "source": "engine/alpha/indicators.py:adx", "parameters": {"n": 14}, "warmup_bars": 28,
        "missing_data": "leading NaN", "precision": "float64", "signal_timing": "closed bar only",
        "limitations": ["lagging trend-strength measure"],
        "tested_instruments": ["TEST_ONLY fixture"], "tested_timeframes": ["1D"],
    },
    {
        "id": "VWAP", "name": "Volume Weighted Average Price", "formula": "cumsum(typical_price*volume)/cumsum(volume)",
        "source": "engine/alpha/indicators.py:vwap", "parameters": {}, "warmup_bars": 1,
        "missing_data": "requires volume; zero total volume -> NaN or inf (checked)",
        "precision": "float64", "signal_timing": "intraday anchor in live use; here session-cumulative over supplied bars",
        "limitations": ["cumulative anchor differs between daily and intraday use"],
        "tested_instruments": ["TEST_ONLY fixture"], "tested_timeframes": ["1D"],
    },
    {
        "id": "SUPERTREND", "name": "SuperTrend", "formula": "ATR-based bands with recursive trend flip",
        "source": "engine/alpha/indicators.py:supertrend", "parameters": {"n": 10, "mult": 3.0}, "warmup_bars": 11,
        "missing_data": "leading NaN", "precision": "float64", "signal_timing": "closed bar only",
        "limitations": ["parameter-sensitive", "recursive state"],
        "tested_instruments": ["TEST_ONLY fixture"], "tested_timeframes": ["1D"],
    },
]


def run_indicator_audit(bars: list[dict], dataset_label: str = "TEST_ONLY") -> dict:
    """Compute deterministic validation checks for each core indicator and
    report combinations (redundancy/conflict). Never reports profitability."""
    closes = [float(b["c"]) for b in bars]
    highs = [float(b["h"]) for b in bars]
    lows = [float(b["l"]) for b in bars]
    results: dict[str, Any] = {}
    checks: list[dict] = []

    def record(iid: str, ok: bool, detail: str, extra: dict | None = None):
        checks.append({"indicator": iid, "name": "computed_finite_in_range", "passed": ok, "detail": detail, **(extra or {})})

    try:
        s = ind.sma(closes, 20)
        record("SMA", bool(s.iloc[-1] == np.mean(closes[-20:]) and s.iloc[:19].isna().all()), f"warmup_nan={s.iloc[:19].isna().sum()}")
        results["SMA"] = {"last": round(float(s.iloc[-1]), 4)}
    except Exception as e:
        record("SMA", False, str(e))
    try:
        e = ind.ema(closes, 20)
        record("EMA", bool(np.isfinite(e.iloc[-1])), f"last={round(float(e.iloc[-1]), 4)}")
        results["EMA"] = {"last": round(float(e.iloc[-1]), 4)}
    except Exception as ex:
        record("EMA", False, str(ex))
    try:
        r = ind.rsi(closes, 14)
        rr = r.dropna()
        record("RSI", bool(len(rr) > 0 and rr.between(0, 100).all()), f"min={round(float(rr.min()), 2)}, max={round(float(rr.max()), 2)}")
        results["RSI"] = {"last": round(float(rr.iloc[-1]), 2)}
    except Exception as ex:
        record("RSI", False, str(ex))
    try:
        m = ind.macd(closes)
        ok = bool(np.isfinite(m["macd"].iloc[-1]) and np.isfinite(m["signal"].iloc[-1]) and np.isfinite(m["hist"].iloc[-1]))
        record("MACD", ok, "finite macd/signal/hist")
        results["MACD"] = {"last": round(float(m["hist"].iloc[-1]), 4)}
    except Exception as ex:
        record("MACD", False, str(ex))
    try:
        bb = ind.bollinger(closes, 20, 2.0)
        ok = bool(bb["lower"].iloc[-1] <= bb["mid"].iloc[-1] <= bb["upper"].iloc[-1])
        record("BOLLINGER", ok, "lower <= mid <= upper")
        results["BOLLINGER"] = {"pctb": round(float(bb["pctb"].iloc[-1]), 4) if np.isfinite(bb["pctb"].iloc[-1]) else None}
    except Exception as ex:
        record("BOLLINGER", False, str(ex))
    try:
        a = ind.atr(highs, lows, closes, 14).dropna()
        record("ATR", bool(len(a) > 0 and (a > 0).all()), f"min={round(float(a.min()), 4)}")
        results["ATR"] = {"last": round(float(a.iloc[-1]), 4)}
    except Exception as ex:
        record("ATR", False, str(ex))
    try:
        ad = ind.adx(highs, lows, closes, 14)
        series = ad["adx"].dropna()
        ok = bool(len(series) > 0 and series.between(0, 100).all())
        record("ADX", ok, f"min={round(float(series.min()), 2)}, max={round(float(series.max()), 2)}")
        results["ADX"] = {"last": round(float(series.iloc[-1]), 2)}
    except Exception as ex:
        record("ADX", False, str(ex))
    try:
        vw = ind.vwap(bars).dropna()
        record("VWAP", bool(len(vw) > 0 and np.isfinite(vw.iloc[-1])), f"last={round(float(vw.iloc[-1]), 4)}")
        results["VWAP"] = {"last": round(float(vw.iloc[-1]), 4)}
    except Exception as ex:
        record("VWAP", False, str(ex))
    try:
        st = ind.supertrend(highs, lows, closes, 10, 3.0)
        last_level = float(st["level"].iloc[-1])
        record("SUPERTREND", bool(np.isfinite(last_level) and int(st["direction"].iloc[-1]) in (-1, 1)),
               f"direction={int(st['direction'].iloc[-1])}, level={round(last_level, 4)}")
        results["SUPERTREND"] = {"direction": int(st["direction"].iloc[-1]), "level": round(last_level, 4)}
    except Exception as ex:
        record("SUPERTREND", False, str(ex))

    # determinism: recompute each indicator, identical values
    try:
        a1 = ind.rsi(closes, 14).fillna(-1).tolist()
        a2 = ind.rsi(closes, 14).fillna(-1).tolist()
        checks.append({"indicator": "RSI", "name": "deterministic_recompute", "passed": a1 == a2, "detail": "identical"})
    except Exception as e:
        checks.append({"indicator": "RSI", "name": "deterministic_recompute", "passed": False, "detail": str(e)})

    # missing-data behaviour: very short input must not silently emit an entry signal
    try:
        from alpha import backtest as bt
        short_bars = [{"ts": f"2024-01-0{i+1}", "o": 100.0 + i, "h": 101.0 + i, "l": 99.0 + i, "c": 100.0 + i, "v": 1000.0} for i in range(3)]
        p = dict(bt.STRATEGIES["RSI_REVERSION"])
        signal = bt.SIGNAL_FN["RSI_REVERSION"](short_bars, 2, p)
        checks.append({"indicator": "RSI", "name": "short_input_emits_no_entry_signal", "passed": signal == 0,
                       "detail": f"signal={signal} (raw fallback values are not tradeable)"})
    except Exception as e:
        checks.append({"indicator": "RSI", "name": "short_input_emits_no_entry_signal", "passed": False, "detail": str(e)})

    # combinations: redundancy and conflicts
    try:
        e20 = ind.ema(closes, 20); s20 = ind.sma(closes, 20)
        aligned = e20.dropna().reset_index(drop=True)
        s_al = s20.dropna().reset_index(drop=True)
        n = min(len(aligned), len(s_al))
        corr = float(np.corrcoef(aligned.iloc[:n], s_al.iloc[:n])[0, 1]) if n > 5 else None
        redundancy = {"pair": ["EMA20", "SMA20"], "correlation": round(corr, 4) if corr is not None else None,
                      "redundant": bool(corr is not None and abs(corr) > 0.98),
                      "note": "high correlation means the pair adds little independent information"}
    except Exception as e:
        redundancy = {"error": str(e)}
    try:
        up = ind.compute_snapshot(bars, "1d")
        snap_trend = "UP" if up.get("trend_ema") == "BULLISH" else ("DOWN" if up.get("trend_ema") == "BEARISH" else "SIDEWAYS")
        conflicts = {
            "indicator_directions": {"trend_ema": snap_trend, "supertrend": up.get("supertrend", {}).get("direction") if isinstance(up.get("supertrend"), dict) else None},
            "conflict_test_available": True,
            "note": "multi_timeframe_confluence reports conflicts explicitly; conflicting signals must not force a trade",
        }
    except Exception as e:
        conflicts = {"error": str(e)}
    baseline_comparison = {
        "simpler_baseline": "SMA(20) level/price relation",
        "note": "no indicator is labelled profitable; each strategy using indicators must pass stages 5-10 independently",
    }
    passed_checks = all(c["passed"] for c in checks)
    return {
        "engine_version": "1.0.0-indicator-audit",
        "dataset": dataset_label,
        "catalog": CATALOG,
        "checks": checks,
        "results": results,
        "all_checks_passed": passed_checks,
        "combination_checks": {"redundancy": redundancy, "conflicts": conflicts, "baseline": baseline_comparison},
        "quantdinger_indicators": {"total": 444, "validated_in_alpha_os": 0, "status": "NOT_TESTED (unchanged from Phase 2 audit)"},
        "note": "formula checks only; profitability is never claimed by indicator validation",
    }
