"""Market regime assessment for trade authorization.

Wraps the existing `alpha.regime.classify` (single source of truth for the
index regime) and adds:
  - honest degradation when the 210-bar threshold is not met (UNKNOWN, never a guess);
  - per-entry-method compatibility matrix for the candidate setup;
  - a symbol-level regime check that records DISAGREEMENT when the symbol's
    own context fights the index regime.

The regime NEVER authorizes a trade by itself — it only filters.
"""
from __future__ import annotations

from alpha import regime as _regime
from alpha import EngineError

# Which entry methods are compatible with which regime. A strategy may widen
# this through `policy` but never shrink below the hard exclusions.
HARD_EXCLUSIONS: dict[str, set[str]] = {
    "CRISIS": {"BREAKOUT", "BREAKOUT_RETEST", "PULLBACK", "TREND_CONTINUATION",
               "MOMENTUM_CONTINUATION", "VWAP_RECLAIM", "RANGE_TRADING", "MEAN_REVERSION"},
    "BEAR_TRENDING": {"BREAKOUT", "TREND_CONTINUATION", "MOMENTUM_CONTINUATION"},
    "HIGH_VOLATILITY": {"RANGE_TRADING", "MEAN_REVERSION"},
}
DEFAULT_FIT: dict[str, list[str]] = {
    "BULL_TRENDING": ["PULLBACK", "TREND_CONTINUATION", "BREAKOUT", "BREAKOUT_RETEST",
                      "MOMENTUM_CONTINUATION", "VWAP_RECLAIM"],
    "BEAR_TRENDING": ["PULLBACK", "BREAKDOWN", "VWAP_REJECTION", "SR_REJECTION", "MEAN_REVERSION"],
    "SIDEWAYS": ["RANGE_TRADING", "MEAN_REVERSION", "SR_REJECTION"],
    "HIGH_VOLATILITY": ["VOLATILITY_EXPANSION", "BREAKOUT", "BREAKDOWN"],
    "LOW_VOLATILITY_CRUSH": ["BREAKOUT", "VOLATILITY_EXPANSION", "RANGE_TRADING"],
    "CRISIS": [],
}


def assess_regime(index_bars: list[dict] | None, symbol_context: dict | None = None,
                  vix_bars: list[dict] | None = None,
                  policy: dict | None = None) -> dict:
    """Regime verdict + entry-method compatibility.

    policy: optional strategy-level overrides {favored: [METHODS], blocked: [METHODS]}.
    """
    out: dict = {"index_regime": None, "regime_state": "UNKNOWN", "degraded": False,
                 "favored_methods": [], "blocked_methods": [], "hard_blocked": [],
                 "symbol_index_disagreement": None, "notes": []}
    if index_bars and len(index_bars) >= 210:
        out["index_regime"] = _regime.classify(index_bars, vix_bars)
        out["regime_state"] = out["index_regime"]["regime"]
        out["favored_methods"] = list(DEFAULT_FIT.get(out["regime_state"], []))
        out["hard_blocked"] = sorted(HARD_EXCLUSIONS.get(out["regime_state"], set()))
    else:
        out["degraded"] = True
        out["notes"].append(
            f"index regime UNKNOWN: {len(index_bars or [])} index bars supplied, 210 required — "
            "regime filter not applied (recorded honestly, not guessed)")
    # symbol vs index disagreement (evidence, not a blocker by itself)
    if symbol_context and out["regime_state"] not in ("UNKNOWN", None):
        sym = (symbol_context.get("direction") or {}).get("state")
        if sym:
            bull_index = out["regime_state"] == "BULL_TRENDING"
            bull_sym = sym in ("BULLISH", "BREAKOUT")
            bear_index = out["regime_state"] == "BEAR_TRENDING"
            bear_sym = sym in ("BEARISH", "BREAKDOWN")
            if bull_index and bear_sym:
                out["symbol_index_disagreement"] = "SYMBOL_WEAK_IN_BULL_INDEX"
                out["notes"].append("symbol trending down while index regime is bullish — long setups need stronger confirmation")
            elif bear_index and bull_sym:
                out["symbol_index_disagreement"] = "SYMBOL_STRONG_IN_BEAR_INDEX"
                out["notes"].append("symbol trending up while index regime is bearish — possible counter-trend leader; flagged")
    # strategy policy can only narrow (never widen hard exclusions)
    if policy:
        blocked = set(out["hard_blocked"]) | set(policy.get("blocked") or [])
        favored = [m for m in (policy.get("favored") or out["favored_methods"]) if m not in blocked]
        out["favored_methods"] = favored
        out["blocked_methods"] = sorted(blocked)
    else:
        out["blocked_methods"] = sorted(set(out["hard_blocked"]))
    return out


def method_allowed(regime: dict, method: str) -> bool:
    return method not in regime.get("blocked_methods", [])
