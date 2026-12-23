"""QUANT RESEARCH FACTORY — factor lab core (addendum §A, phase 1).

Deterministic factor evaluation in the RD-Agent(Q) spirit — hypothesis →
factor panel → information coefficient → out-of-sample check → redundancy
pruning → versioned, reproducible experiment record — implemented as a pure,
LLM-free Python library so every number is auditable.

A "factor" is a function over one symbol's OHLCV bars producing a value per
date. The panel stacks all symbols; the information coefficient (Spearman rank
IC) measures each factor's cross-sectional/time-pooled association with the
forward return over `horizon` bars. Redundant factors (|ρ| > threshold) are
clustered so the research desk keeps an orthogonal set, never a pile of
duplicates. Experiment records carry seed, horizon, dataset fingerprint and a
config hash — two runs with the same inputs produce byte-identical records.
"""
from __future__ import annotations

import hashlib
import json

import numpy as np
import pandas as pd

from alpha.indicators import atr, ema, rsi

CODE_VERSION = "factors-1.0.0"


# ─────────────────────────── factor definitions ─────────────────────────────

def _frame(bars: list[dict]) -> pd.DataFrame:
    df = pd.DataFrame(bars)
    df["ts"] = pd.to_datetime(df["ts"])
    df = df.sort_values("ts").set_index("ts")
    for col in ("o", "h", "l", "c", "v"):
        df[col] = pd.to_numeric(df[col], errors="coerce")
    return df.dropna(subset=["c"])


def _factors_for_frame(df: pd.DataFrame) -> pd.DataFrame:
    c, h, l, v = df["c"], df["h"], df["l"], df["v"]
    ret = c.pct_change()
    out = pd.DataFrame(index=df.index)
    out["mom_6m"] = c / c.shift(126) - 1.0
    out["rev_1m"] = -(c / c.shift(21) - 1.0)
    out["vol_20d"] = ret.rolling(20).std()
    out["vol_ratio_20_60"] = ret.rolling(20).std() / (ret.rolling(60).std() + 1e-12)
    out["volume_z20"] = (v - v.rolling(20).mean()) / (v.rolling(20).std() + 1e-12)
    out["rsi_reversal"] = -(rsi(c, 14) - 50.0) / 50.0
    out["atr_pct"] = atr(h, l, c, 14) / c
    out["ema_gap"] = (ema(c, 9) - ema(c, 21)) / (ema(c, 21) + 1e-12)
    gap = (df["o"] / c.shift(1) - 1.0).abs()
    out["gap_freq_20d"] = (gap > 0.01).rolling(20).mean()
    loc = (c - l) / (h - l + 1e-12)
    out["close_loc_20d"] = loc.rolling(20).mean()
    return out.replace([np.inf, -np.inf], np.nan)


FACTOR_NAMES = ["mom_6m", "rev_1m", "vol_20d", "vol_ratio_20_60", "volume_z20",
                "rsi_reversal", "atr_pct", "ema_gap", "gap_freq_20d", "close_loc_20d"]


def build_panel(frames: dict[str, list[dict]], horizon: int = 5) -> pd.DataFrame:
    """{symbol: bars} → long panel with factor columns + `fwd_ret` (horizon)."""
    parts = []
    for symbol, bars in frames.items():
        df = _frame(bars)
        f = _factors_for_frame(df)
        f["symbol"] = symbol
        f["close"] = df["c"]
        f["fwd_ret"] = df["c"].shift(-horizon) / df["c"] - 1.0
        parts.append(f.reset_index().rename(columns={"index": "date", "ts": "date"}))
    panel = pd.concat(parts, ignore_index=True)
    if panel.empty or panel["date"].nunique() < 30:
        raise ValueError("build_panel: not enough valid dated bars to build a factor panel")
    return panel


# ─────────────────────────── information coefficient ────────────────────────

def _rank_ic(panel: pd.DataFrame, factor: str, target: str) -> float | None:
    sub = panel[[factor, target]].dropna()
    if len(sub) < 30:
        return None
    # A constant factor (or constant target) carries no rank information; its
    # rank correlation is undefined. Return None instead of letting numpy
    # divide by a zero standard deviation (RuntimeWarning under -W error).
    if sub[factor].nunique() < 2 or sub[target].nunique() < 2:
        return None
    ic = sub[factor].rank().corr(sub[target].rank())
    return float(ic) if np.isfinite(ic) else None


def factor_ic(panel: pd.DataFrame, factors: list[str] | None = None) -> dict[str, float | None]:
    """Pooled rank IC per factor against `fwd_ret` (already horizon-shifted)."""
    return {f: _rank_ic(panel, f, "fwd_ret") for f in (factors or FACTOR_NAMES)}


def split_oos(panel: pd.DataFrame, train_frac: float = 0.7, horizon: int = 5,
              purge: bool = True, embargo: int = 0) -> tuple[pd.DataFrame, pd.DataFrame, str]:
    """Chronological split — the out-of-sample block is strictly the LATER dates.

    Forward-label leakage guard: a training row's outcome window extends
    `horizon` bars into the future. Rows whose window crosses the split boundary
    are PURGED from the in-sample block, plus an optional `embargo` of extra
    bars, so no future-derived label leaks into training.
    """
    dates = np.sort(panel["date"].unique())
    if len(dates) < 30:
        raise ValueError("split_oos: not enough dates for a meaningful OOS split")
    cut = dates[int(len(dates) * train_frac)]
    is_df = panel[panel["date"] < cut]
    if purge:
        cut_idx = int(np.searchsorted(dates, cut))
        # last training date whose outcome window stays inside the IS block
        safe_idx = cut_idx - int(horizon) - int(embargo)
        if safe_idx > 0:
            is_df = is_df[is_df["date"] < dates[safe_idx]]
    oos_df = panel[panel["date"] >= cut]
    return is_df, oos_df, str(cut)


# ─────────────────────────── redundancy detection ────────────────────────────

def redundancy(values: pd.DataFrame, threshold: float = 0.8) -> dict:
    """Greedy redundancy pruning: keep the first factor in a correlation group,
    flag the rest redundant when |ρ| exceeds the threshold against any kept one.

    Constant columns (zero variance) are reported separately — their rank
    correlation is undefined and must never reach numpy's covariance kernel.
    """
    cols = [c for c in values.columns if values[c].notna().sum() >= 30]
    constant = [c for c in cols if values[c].nunique(dropna=True) < 2]
    cols = [c for c in cols if c not in constant]
    kept: list[str] = []
    redundant: dict[str, str] = {}
    if cols:
        corr = values[cols].rank().corr()
        for c in cols:
            against = next((k for k in kept
                            if np.isfinite(float(corr.loc[c, k]))
                            and abs(float(corr.loc[c, k])) > threshold), None)
            if against is None:
                kept.append(c)
            else:
                redundant[c] = against
    return {"kept": kept, "redundant": redundant, "constant": constant,
            "threshold": threshold}


# ─────────────────── cross-sectional factor diagnostics (§5.2) ───────────────────

def cross_sectional_ic(panel: pd.DataFrame, factor: str, target: str = "fwd_ret",
                       min_obs: int = 5) -> dict:
    """Per-date cross-sectional Rank IC and its summary statistics.

    Returns per-date ICs plus mean IC, IC standard deviation, ICIR
    (mean/std), positive-IC frequency and the number of valid dates. Constant
    cross-sections (fewer than `min_obs` symbols or zero variance) are skipped
    and counted — never silently treated as zero IC.
    """
    need = [c for c in ("date", factor, target) if c not in panel.columns]
    if need:
        raise ValueError(f"cross_sectional_ic: missing columns {need}")
    # Early exit: if no date can possibly have enough symbols, skip the loop.
    if panel.groupby("date").size().max() < min_obs:
        return {"factor": factor, "n_dates": 0, "skipped_dates": int(panel["date"].nunique()),
                "mean_ic": None, "ic_std": None, "icir": None,
                "positive_ic_freq": None, "per_date_ic": []}
    ics = []
    skipped = 0
    for _, grp in panel.groupby("date"):
        sub = grp[[factor, target]].dropna()
        if len(sub) < min_obs or sub[factor].nunique() < 2 or sub[target].nunique() < 2:
            skipped += 1
            continue
        ic = sub[factor].rank().corr(sub[target].rank())
        if np.isfinite(ic):
            ics.append(float(ic))
    arr = np.asarray(ics, dtype=float)
    if arr.size == 0:
        return {"factor": factor, "n_dates": 0, "skipped_dates": skipped,
                "mean_ic": None, "ic_std": None, "icir": None,
                "positive_ic_freq": None, "per_date_ic": []}
    mean = float(arr.mean())
    std = float(arr.std(ddof=1)) if arr.size > 1 else 0.0
    return {
        "factor": factor,
        "n_dates": int(arr.size),
        "skipped_dates": int(skipped),
        "mean_ic": round(mean, 4),
        "ic_std": round(std, 4),
        "icir": round(mean / std, 3) if std > 0 else None,
        "positive_ic_freq": round(float((arr > 0).mean()), 3),
        "per_date_ic": [round(float(x), 4) for x in arr],
    }


def quantile_returns(panel: pd.DataFrame, factor: str, target: str = "fwd_ret",
                     n_quantiles: int = 5, min_obs: int = 10) -> dict:
    """Per-date quantile portfolios and the long-short (top-bottom) spread."""
    need = [c for c in ("date", factor, target) if c not in panel.columns]
    if need:
        raise ValueError(f"quantile_returns: missing columns {need}")
    _thresh = max(min_obs, n_quantiles * 2)
    if panel.groupby("date").size().max() < _thresh:
        return {"factor": factor, "n_quantiles": n_quantiles, "n_dates": 0,
                "mean_spread": None, "spread_std": None, "long_short_sharpe": None}
    spreads = []
    for _, grp in panel.groupby("date"):
        sub = grp[[factor, target]].dropna()
        if len(sub) < max(min_obs, n_quantiles * 2) or sub[factor].nunique() < n_quantiles:
            continue
        try:
            q = pd.qcut(sub[factor].rank(method="first"), n_quantiles, labels=False)
        except ValueError:
            continue
        means = sub.groupby(q)[target].mean()
        if means.isna().any():
            continue
        spreads.append(float(means.iloc[-1] - means.iloc[0]))
    arr = np.asarray(spreads, dtype=float)
    if arr.size == 0:
        return {"factor": factor, "n_dates": 0, "mean_spread": None, "spread_std": None,
                "long_short_sharpe": None}
    std = float(arr.std(ddof=1)) if arr.size > 1 else 0.0
    return {
        "factor": factor,
        "n_quantiles": n_quantiles,
        "n_dates": int(arr.size),
        "mean_spread": round(float(arr.mean()), 5),
        "spread_std": round(std, 5),
        "long_short_sharpe": round(float(arr.mean() / std), 3) if std > 0 else None,
    }


def factor_turnover(panel: pd.DataFrame, factor: str, min_obs: int = 5) -> dict:
    """Rank autocorrelation of the factor between consecutive dates (1.0 = fully
    persistent; 0.0 = complete reshuffle) and the implied daily turnover."""
    if factor not in panel.columns:
        raise ValueError(f"factor_turnover: missing factor column {factor}")
    if panel.groupby("date").size().max() < min_obs:
        return {"factor": factor, "n_pairs": 0, "mean_rank_autocorr": None, "turnover_estimate": None}
    dates = sorted(panel["date"].unique())
    cors = []
    for d0, d1 in zip(dates, dates[1:]):
        a = panel[panel["date"] == d0][["symbol", factor]].dropna()
        b = panel[panel["date"] == d1][["symbol", factor]].dropna()
        merged = a.merge(b, on="symbol", suffixes=("_a", "_b"))
        if len(merged) < min_obs or merged[f"{factor}_a"].nunique() < 2 \
                or merged[f"{factor}_b"].nunique() < 2:
            continue
        ic = merged[f"{factor}_a"].rank().corr(merged[f"{factor}_b"].rank())
        if np.isfinite(ic):
            cors.append(float(ic))
    if not cors:
        return {"factor": factor, "n_pairs": 0, "mean_rank_autocorr": None, "turnover_estimate": None}
    mean_ac = float(np.mean(cors))
    # rank autocorrelation ρ → roughly (1-ρ)/2 of names change ends each day
    return {"factor": factor, "n_pairs": len(cors),
            "mean_rank_autocorr": round(mean_ac, 4),
            "turnover_estimate": round((1.0 - mean_ac) / 2.0, 4)}


def cost_aware_spread(panel: pd.DataFrame, factor: str, target: str = "fwd_ret",
                      cost_bps: float = 10.0, n_quantiles: int = 5,
                      base: dict | None = None) -> dict:
    """Long-short spread net of a proportional round-trip cost (in bps)."""
    if base is None:
        base = quantile_returns(panel, factor, target, n_quantiles)
    if base.get("mean_spread") is None:
        return {**base, "cost_bps": cost_bps, "net_spread": None}
    net = base["mean_spread"] - cost_bps / 1e4
    return {**base, "cost_bps": cost_bps,
            "net_spread": round(float(net), 5),
            "note": "spread net of proportional round-trip cost; ignores market impact"}


def ic_decay(panel: pd.DataFrame, factor: str, horizons: list[int] | None = None) -> dict:
    """Rank IC at increasing forward horizons — how quickly the signal decays.

    Recomputes forward returns from the panel's close series per symbol, so the
    panel must contain `close` and `symbol` columns (build_panel provides them).
    """
    horizons = horizons or [1, 5, 10, 21]
    if "close" not in panel.columns or "symbol" not in panel.columns:
        raise ValueError("ic_decay: panel needs 'close' and 'symbol' columns")
    out = {}
    for h in horizons:
        fwd = panel.groupby("symbol")["close"].shift(-h) / panel["close"] - 1.0
        tmp = panel[[factor, "date"]].copy()
        tmp["fwd_h"] = fwd.values
        ic = _rank_ic(tmp, factor, "fwd_h")
        out[str(h)] = round(ic, 4) if ic is not None else None
    return {"factor": factor, "ic_by_horizon": out}


# ─────────────────── dataset fingerprinting (§5.3) ───────────────────

def dataset_fingerprint(frames: dict[str, list[dict]], meta: dict | None = None) -> dict:
    """Content-based, reproducible dataset fingerprint.

    Hashes the ACTUAL bar content (canonical JSON: sorted keys, fixed float
    formatting) plus provider identity, adjustment version, cleaning rules and
    schema — not merely the symbol/date-range/row-count summary. Any change to
    a single price changes the fingerprint.
    """
    canon = {
        "schema_version": 1,
        "bars": {s: [[str(b.get("ts")), _f(b.get("o")), _f(b.get("h")),
                      _f(b.get("l")), _f(b.get("c")), _f(b.get("v"))]
                     for b in bars]
                 for s, bars in sorted(frames.items())},
        "meta": meta or {},
    }
    payload = json.dumps(canon, sort_keys=True, separators=(",", ":")).encode()
    digest = hashlib.sha256(payload).hexdigest()
    return {
        "fingerprint": digest[:24],
        "algorithm": "sha256",
        "canonicalization": "json sorted-keys fixed-float",
        "content_hashed": True,
        "meta": meta or {},
    }


def _f(x) -> str:
    try:
        return f"{float(x):.8f}"
    except (TypeError, ValueError):
        return "null"


# ─────────────────────────── experiment runner ───────────────────────────────

def run_experiment(frames: dict[str, list[dict]], horizon: int = 5, seed: int = 42,
                   version: str = CODE_VERSION, ic_threshold_note: str = "") -> dict:
    """Full reproducible experiment record (prompt §D fields)."""
    if seed < 0:
        raise ValueError("seed must be non-negative")
    panel = build_panel(frames, horizon=horizon)
    # split with forward-label purge: training rows whose outcome window
    # crosses the boundary are removed (no future-derived labels in IS)
    is_df, oos_df, split_date = split_oos(panel, horizon=horizon, purge=True)

    ic_is = factor_ic(is_df)
    ic_oos = factor_ic(oos_df)
    red = redundancy(panel[FACTOR_NAMES])

    # content-based fingerprint: hashes actual bars, provider and cleaning rules
    fp = dataset_fingerprint(frames, meta={
        "provider": "unknown-unless-supplied",
        "adjustment_version": "as-provided",
        "cleaning": "build_panel dropna(c)",
        "feature_definitions": sorted(FACTOR_NAMES),
        "schema": ["ts", "o", "h", "l", "c", "v"],
        "horizon": horizon,
    })
    dataset_fingerprint_str = fp["fingerprint"]
    config = {"horizon": horizon, "seed": seed, "train_frac": 0.7,
              "redundancy_threshold": 0.8, "purge_overlap": True}
    config_hash = hashlib.sha1(json.dumps(config, sort_keys=True).encode()).hexdigest()[:12]

    # §5.2 diagnostics on the full panel (deterministic)
    diagnostics = {}
    for f in FACTOR_NAMES:
        qr = quantile_returns(panel, f)
        diagnostics[f] = {
            "cross_sectional": {k: v for k, v in cross_sectional_ic(panel, f).items()
                                if k != "per_date_ic"},
            "quantiles": qr,
            "turnover": factor_turnover(panel, f),
            "cost_aware": cost_aware_spread(panel, f, cost_bps=10.0, base=qr),
        }

    record = {
        "experiment_id": hashlib.sha1(f"{dataset_fingerprint_str}:{config_hash}:{version}".encode()).hexdigest()[:16],
        "code_version": version,
        "dataset_fingerprint": dataset_fingerprint_str,
        "dataset_fingerprint_detail": fp,
        "dataset_symbols": sorted(frames.keys()),
        "n_rows": int(len(panel)),
        "horizon": horizon,
        "seed": seed,
        "config": config,
        "config_hash": config_hash,
        "split_date": split_date,
        "split_purged_overlap_rows": int(len(panel[(panel["date"] < split_date)]) - len(is_df)),
        "ic_in_sample": ic_is,
        "ic_out_of_sample": ic_oos,
        "redundancy": red,
        "factor_diagnostics": diagnostics,
        "evaluated_factors": FACTOR_NAMES,
        "note": ic_threshold_note or "rank IC; |IC|<0.02 is noise-level for this sample size",
    }
    record["record_hash"] = hashlib.sha1(
        json.dumps({k: record[k] for k in sorted(record.keys())}, sort_keys=True, default=str).encode()
    ).hexdigest()[:16]
    return record


def research_report(record: dict) -> str:
    """Render an experiment record as a markdown research report."""
    lines = [
        "# Quant research experiment — factor evaluation",
        "",
        f"- experiment: `{record['experiment_id']}` (record hash `{record['record_hash']}`)",
        f"- code version: `{record['code_version']}` · seed {record['seed']} · horizon {record['horizon']} bars",
        f"- dataset: {record['dataset_fingerprint']} · symbols: {', '.join(record['dataset_symbols'])} · rows {record['n_rows']}",
        f"- in-sample < {record['split_date']} ≤ out-of-sample (chronological, no leakage)",
        "",
        "| Factor | IC (in-sample) | IC (out-of-sample) |",
        "|---|---|---|",
    ]
    for f in record["evaluated_factors"]:
        i = record["ic_in_sample"].get(f)
        o = record["ic_out_of_sample"].get(f)
        fmt = lambda v: "n/a" if v is None else f"{v:+.3f}"
        lines.append(f"| {f} | {fmt(i)} | {fmt(o)} |")
    if record["redundancy"]["redundant"]:
        lines += ["", "## Redundant factors pruned (|ρ| > threshold)", ""]
        lines += [f"- `{f}` duplicates `{against}`" for f, against in record["redundancy"]["redundant"].items()]
    lines += ["", "*Honest limitations: pooled rank IC is not a guarantee of live alpha; "
              "single-market sample; results are research, not investment advice.*"]
    return "\n".join(lines)
