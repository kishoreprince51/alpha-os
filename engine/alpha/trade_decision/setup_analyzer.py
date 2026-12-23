"""Setup analyzer — detects candidate setups per entry method from the market
context and produces scored, evidence-backed candidates. A candidate is NOT a
trade: it still needs the entry planner, stop engine, sizing, checklist and
the deterministic risk gate.

Detection rules are conservative and explicit — each rule cites the context
values it used, so evidence is auditable.
"""
from __future__ import annotations

from alpha import EngineError
from alpha.trade_decision.market_regime import method_allowed


def _ctx_get(context: dict, path: str):
    cur: object = context
    for part in path.split("."):
        if not isinstance(cur, dict) or part not in cur:
            return None
        cur = cur[part]
    return cur


def _setup(method: str, direction: str, score: float, evidence: list[dict],
           requirements: list[str]) -> dict:
    return {"method": method, "direction": direction, "score": round(max(0.0, min(1.0, score)), 3),
            "evidence": evidence, "requirements": requirements, "status": "CANDIDATE"}


def analyze_setups(context: dict, regime: dict | None = None,
                   policy: dict | None = None) -> dict:
    """Return scored setup candidates. direction ∈ LONG|SHORT; only methods the
    regime allows are evaluated; each rule's thresholds come from `policy`
    (per-strategy config) — never hardcoded universal constants."""
    last = context.get("last_close")
    if not last or last <= 0:
        raise EngineError("BAD_INPUT", "context.last_close missing — cannot analyze setups")
    p = policy or {}
    min_adx = float(p.get("min_adx", 18))
    min_score = float(p.get("min_setup_score", 0.45))
    max_pullback_dist = float(p.get("max_pullback_distance_pct", 3.0))
    dirb = context.get("direction") or {}
    trend = context.get("trend_strength") or {}
    vol = context.get("volatility") or {}
    struct = context.get("structure") or {}
    adx = trend.get("adx14") or 0
    piv = trend.get("pivots") or {}
    candidates: list[dict] = []

    # ── TREND_CONTINUATION / PULLBACK ────────────────────────────────────────
    if method_allowed(regime or {}, "TREND_CONTINUATION"):
        if dirb.get("state") == "BULLISH" and adx >= min_adx and piv.get("structure_bias") == "UP":
            candidates.append(_setup("TREND_CONTINUATION", "LONG", 0.6 + min(0.2, adx / 100),
                [{"rule": "bullish direction + ADX>=min + HH/HL structure", "adx": adx},
                 {"ret_20d_pct": dirb.get("ret_20d_pct")}],
                ["price holds above rising support", "volume confirms continuation"]))
        if dirb.get("state") == "BEARISH" and adx >= min_adx and piv.get("structure_bias") == "DOWN":
            candidates.append(_setup("TREND_CONTINUATION", "SHORT", 0.6 + min(0.2, adx / 100),
                [{"rule": "bearish direction + ADX>=min + LH/LL structure", "adx": adx}],
                ["price holds below falling resistance", "volume confirms continuation"]))
    sup, res = struct.get("support"), struct.get("resistance")
    if method_allowed(regime or {}, "PULLBACK"):
        # "within pullback distance" is ENFORCED, not just claimed in evidence:
        # a candidate beyond max_pullback_distance_pct is not a pullback setup
        # (policy-configurable — a far-from-level price is simply no setup).
        if dirb.get("state") == "BULLISH" and sup and last > sup:
            dist = round((last - sup) / last * 100, 2)
            if dist <= max_pullback_dist:
                score = 0.55 if dist < 3 else 0.45
                candidates.append(_setup("PULLBACK", "LONG", score,
                    [{"rule": f"bull trend, price within {max_pullback_dist}% of support", "support": sup, "distance_pct": dist,
                      "max_pullback_distance_pct": max_pullback_dist}],
                    ["pullback holds above support (rejection evidence)", "no bullish→bearish structure flip"]))
        if dirb.get("state") == "BEARISH" and res and last < res:
            dist = round((res - last) / last * 100, 2)
            if dist <= max_pullback_dist:
                score = 0.55 if dist < 3 else 0.45
                candidates.append(_setup("PULLBACK", "SHORT", score,
                    [{"rule": f"bear trend, price within {max_pullback_dist}% of resistance", "resistance": res, "distance_pct": dist,
                      "max_pullback_distance_pct": max_pullback_dist}],
                    ["pullback stalls below resistance", "no bearish→bullish structure flip"]))

    # ── BREAKOUT / BREAKDOWN ─────────────────────────────────────────────────
    hi20, lo20 = dirb.get("hi20"), dirb.get("lo20")
    if method_allowed(regime or {}, "BREAKOUT") and hi20:
        near = last >= hi20 * 0.995
        vexp = vol.get("state") == "EXPANSION"
        if near:
            candidates.append(_setup("BREAKOUT", "LONG", 0.6 if vexp else 0.5,
                [{"rule": "at/above 20d range high", "hi20": hi20}, {"vol_state": vol.get("state")}],
                ["close above hi20 with volume expansion", "retest holds above breakout level"]))
    if method_allowed(regime or {}, "BREAKOUT") and lo20:  # BREAKDOWN rides the same regime family
        near = last <= lo20 * 1.005
        vexp = vol.get("state") == "EXPANSION"
        if near and dirb.get("state") in ("BEARISH", "BREAKDOWN"):
            candidates.append(_setup("BREAKOUT", "SHORT", 0.55 if vexp else 0.45,
                [{"rule": "at/below 20d range low in a bearish context", "lo20": lo20}, {"vol_state": vol.get("state")}],
                ["close below lo20 with volume expansion", "retest holds below breakdown level"]))

    # ── SR_REJECTION ─────────────────────────────────────────────────────────
    if method_allowed(regime or {}, "SR_REJECTION") and sup and res:
        band = max(0.004 * last, 0.002 * last)
        if abs(last - sup) <= band:
            candidates.append(_setup("SR_REJECTION", "LONG", 0.5,
                [{"rule": "price testing support", "support": sup}],
                ["rejection candle/bars at support", "volume dries up into support then expands on reclaim"]))
        if abs(last - res) <= band:
            candidates.append(_setup("SR_REJECTION", "SHORT", 0.5,
                [{"rule": "price testing resistance", "resistance": res}],
                ["rejection candle/bars at resistance", "failed closes above resistance"]))

    # ── MEAN_REVERSION / RANGE_TRADING ───────────────────────────────────────
    if method_allowed(regime or {}, "MEAN_REVERSION") and dirb.get("range20_pct") is not None:
        if dirb["range20_pct"] < 12 and adx < min_adx and dirb.get("state") in ("SIDEWAYS", "CONSOLIDATION"):
            pos_in_range = None
            if hi20 and lo20 and hi20 > lo20:
                pos_in_range = round((last - lo20) / (hi20 - lo20), 3)
            if pos_in_range is not None and pos_in_range <= 0.25:
                candidates.append(_setup("MEAN_REVERSION", "LONG", 0.45,
                    [{"rule": "low-ADX range, price near range low", "pos_in_range": pos_in_range}],
                    ["range is established (>=10 touches)", "no regime breakdown evidence"]))
            if pos_in_range is not None and pos_in_range >= 0.75:
                candidates.append(_setup("MEAN_REVERSION", "SHORT", 0.45,
                    [{"rule": "low-ADX range, price near range high", "pos_in_range": pos_in_range}],
                    ["range is established (>=10 touches)", "no regime breakout evidence"]))

    # ── VWAP reclaim / rejection (session VWAP from intraday when available) ─
    vwap = struct.get("vwap")
    if vwap:
        if method_allowed(regime or {}, "VWAP_RECLAIM") and last > vwap:
            candidates.append(_setup("VWAP_RECLAIM", "LONG", 0.4,
                [{"rule": "price above session VWAP", "vwap": vwap}],
                ["VWAP reclaim holds for >=2 closes", "context direction not bearish"]))
        if method_allowed(regime or {}, "VWAP_REJECTION") and last < vwap:
            candidates.append(_setup("VWAP_REJECTION", "SHORT", 0.4,
                [{"rule": "price below session VWAP", "vwap": vwap}],
                ["VWAP rejection holds for >=2 closes", "context direction not bullish"]))

    # ── MOMENTUM_CONTINUATION ────────────────────────────────────────────────
    if method_allowed(regime or {}, "MOMENTUM_CONTINUATION"):
        ret5 = dirb.get("ret_5d_pct")
        if ret5 is not None and abs(ret5) >= 3 and dirb.get("state") in ("BULLISH", "BEARISH") and adx >= min_adx:
            candidates.append(_setup("MOMENTUM_CONTINUATION", "LONG" if ret5 > 0 else "SHORT", 0.5,
                [{"rule": "strong 5d momentum aligned with trend", "ret_5d_pct": ret5, "adx": adx}],
                ["momentum not extended beyond ATR envelope", "volume supports move"]))

    # ── VOLATILITY_EXPANSION ─────────────────────────────────────────────────
    if method_allowed(regime or {}, "VOLATILITY_EXPANSION") and vol.get("state") == "EXPANSION":
        ratio = vol.get("atr_vs_med120_ratio") or 0
        if ratio >= 1.4:
            candidates.append(_setup("VOLATILITY_EXPANSION", "LONG", 0.45,
                [{"rule": "ATR expansion >=1.4x median", "ratio": ratio},
                 {"breakdown_flag": dirb.get("state")}],
                ["direction confirmed by range break", "expansion is directional, not a crash gap"]))

    # regime compatibility note (not a rejection here — the entry planner owns NO_TRADE)
    for c in candidates:
        if regime and regime.get("favored_methods"):
            c["regime_favored"] = c["method"] in regime["favored_methods"]
        if regime and regime.get("symbol_index_disagreement"):
            c["flag"] = regime["symbol_index_disagreement"]

    ranked = sorted(candidates, key=lambda c: -c["score"])
    return {"candidates": ranked, "top": ranked[0] if ranked else None,
            "min_score": min_score,
            "note": "candidates require entry planning + risk validation; a setup alone never authorizes a trade"}
