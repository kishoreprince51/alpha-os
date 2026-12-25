"""Deterministic strategy backtester with realistic costs and honest execution.

Execution model (no look-ahead, by construction):
  - signals are computed from CLOSED bars only;
  - a signal on bar t's close is executed at bar t+1's OPEN (NEXT_OPEN);
  - stop/target exits are evaluated intrabar against bar high/low with honest
    gap handling: a bar that OPENS beyond a barrier fills at the OPEN
    (gap-through), never at the barrier price;
  - ENTRY-DAY evaluation: the bar on which a position is opened IS checked for
    stop/target touches after the entry fill (no blind entry day);
  - when both barriers are touched inside one daily bar the intrabar sequence
    is unknowable; the default policy is CONSERVATIVE_STOP_FIRST (worst case);
  - rule-based exits computed on a close are queued and filled at the NEXT
    open. A close-computed signal never receives a fill at that same close;
    MARKET_ON_CLOSE is only allowed for strategies that explicitly declare
    PRE_CLOSE signal timing;
  - end-of-period liquidation happens BEFORE the final equity point, so
    simulation final equity and metrics final equity agree exactly;
  - every leg pays the date-aware statutory charge schedule (paper.charges)
    plus spread/impact slippage;
  - sizing is fixed-fractional on the CURRENT equity (no martingale);
  - liquidity constraints (ADV or bar-volume participation) produce honest
    partial fills or entry rejections — never fictitious full fills.

Evaluation modes:
  INDEPENDENT — train/test/folds each start from the configured capital and are
                reported as standalone segments (never concatenated into a
                continuous result).
  CONTINUOUS  — one chronological pass; cash and positions carry forward across
                segment boundaries; segment metrics are views of the single
                continuous equity curve.

Execution fidelity is explicit and reported in every result: DAILY_OHLC
(default) and INTRADAY_BAR are implemented; TICK and ORDER_BOOK are named but
deliberately NOT implemented — daily bars cannot represent tick or queue
execution, and this simulator never claims otherwise.

Known limitations stated honestly in every result: single-symbol input (the
portfolio simulator in alpha.backtest_portfolio handles multi-symbol), OHLC
bars only (no intrabar path), and historical results are not predictive of
future performance.
"""
from __future__ import annotations

import math
from typing import Any, Callable

from alpha import paper
from alpha.indicators import atr, rsi, sma, supertrend

ANNUALISATION_DAYS = 252

STRATEGIES = {
    "SMA_CROSS": {"fast": 20, "slow": 50, "stop_pct": 3.0, "target_pct": 0, "allow_short": False},
    "RSI_REVERSION": {"n": 14, "buy_below": 30, "exit_above": 50, "stop_pct": 3.0, "allow_short": False},
    "BREAKOUT_20": {"n": 20, "stop_pct": 3.0, "allow_short": False},
    "SUPERTREND": {"period": 10, "mult": 3.0, "stop_pct": 0.0, "allow_short": True},
}

# ── execution vocabulary (explicit, validated, reported in results) ──
EXECUTION_POLICIES = ("NEXT_OPEN", "MARKET_ON_CLOSE", "STOP_MARKET", "LIMIT", "STOP_LIMIT")
FIDELITY_MODES = ("DAILY_OHLC", "INTRADAY_BAR", "TICK", "ORDER_BOOK")
SUPPORTED_FIDELITY = ("DAILY_OHLC", "INTRADAY_BAR")
INTRABAR_POLICIES = ("CONSERVATIVE_STOP_FIRST", "TARGET_FIRST")
EVALUATION_MODES = ("INDEPENDENT", "CONTINUOUS")
ENTRY_ORDER_TYPES = ("MARKET", "LIMIT", "STOP_MARKET", "STOP_LIMIT")


def _last(series):
    """Final scalar of a pandas Series, or None when missing/NaN."""
    import pandas as pd
    if series is None:
        return None
    try:
        v = series.iloc[-1]
    except Exception:
        return None
    if v is None or (isinstance(v, float) and math.isnan(v)) or pd.isna(v):
        return None
    return float(v)


def _signal_sma_cross(bars: list[dict], i: int, params: dict) -> int:
    if i < params["slow"] + 1:
        return 0
    fast = _last(sma([b["c"] for b in bars[: i + 1]], params["fast"]))
    slow = _last(sma([b["c"] for b in bars[: i + 1]], params["slow"]))
    prev_f = _last(sma([b["c"] for b in bars[:i]], params["fast"]))
    prev_s = _last(sma([b["c"] for b in bars[:i]], params["slow"]))
    if None in (fast, slow, prev_f, prev_s):
        return 0
    if prev_f <= prev_s and fast > slow:
        return 1   # golden cross → long
    if prev_f >= prev_s and fast < slow and params.get("allow_short"):
        return -1  # death cross → short
    return 0


def _signal_rsi(bars: list[dict], i: int, params: dict) -> int:
    closes = [b["c"] for b in bars[: i + 1]]
    val = _last(rsi(closes, params["n"]))
    if val is None:
        return 0
    # single-position reversion: long when oversold; exit handled by target/stop/exit rule
    if val < params["buy_below"]:
        return 1
    return 0


def _signal_breakout(bars: list[dict], i: int, params: dict) -> int:
    n = params["n"]
    if i < n + 1:
        return 0
    prior = bars[i - n: i]
    hi = max(float(b["h"]) for b in prior)
    lo = min(float(b["l"]) for b in prior)
    c = float(bars[i]["c"])
    prev_c = float(bars[i - 1]["c"])
    if prev_c <= hi and c > hi:
        return 1
    if params.get("allow_short") and prev_c >= lo and c < lo:
        return -1
    return 0


def _signal_supertrend(bars: list[dict], i: int, params: dict) -> int:
    if i < 60:
        return 0
    window = bars[: i + 1]
    st_dir = _last(supertrend([float(b["h"]) for b in window], [float(b["l"]) for b in window],
                              [float(b["c"]) for b in window], params["period"], params["mult"])["direction"])
    pw = bars[:i]
    st_dir_prev = _last(supertrend([float(b["h"]) for b in pw], [float(b["l"]) for b in pw],
                                   [float(b["c"]) for b in pw], params["period"], params["mult"])["direction"])
    if st_dir is None or st_dir_prev is None:
        return 0
    if st_dir_prev < 0 and st_dir > 0:
        return 1
    if st_dir_prev > 0 and st_dir < 0 and params.get("allow_short"):
        return -1
    return 0


SIGNAL_FN: dict[str, Callable] = {
    "SMA_CROSS": _signal_sma_cross,
    "RSI_REVERSION": _signal_rsi,
    "BREAKOUT_20": _signal_breakout,
    "SUPERTREND": _signal_supertrend,
}


def _exit_rules(bars: list[dict], i: int, pos: dict, params: dict) -> int:
    """Return +1 (keep), 0 (rule-exit signal on this close) for rule-based exits.
    Stop/target exits are evaluated intrabar by the simulator itself."""
    strat = params["strategy"]
    c = float(bars[i]["c"])
    long = pos["side"] == "LONG"
    if strat == "RSI_REVERSION":
        val = _last(rsi([b["c"] for b in bars[: i + 1]], params["n"]))
        if val is not None and ((long and val >= params["exit_above"]) or (not long and val <= 100 - params["exit_above"])):
            return 0
    if strat == "BREAKOUT_20":
        n = params["n"]
        if i >= n:
            prior = bars[i - n: i]
            lo = min(float(b["l"]) for b in prior)
            hi = max(float(b["h"]) for b in prior)
            if long and c < lo:
                return 0
            if not long and c > hi:
                return 0
    if strat == "SMA_CROSS" and params.get("allow_short"):
        fast = _last(sma([b["c"] for b in bars[: i + 1]], params["fast"]))
        slow = _last(sma([b["c"] for b in bars[: i + 1]], params["slow"]))
        if fast is not None and slow is not None:
            if long and fast < slow:
                return 0
            if not long and fast > slow:
                return 0
    return 1


def _liq_cap(bars: list[dict], i: int, liq: dict | None) -> int | None:
    """Max shares tradable on bar i under the liquidity constraint, or None."""
    if not liq:
        return None
    pct = float(liq.get("max_participation_pct", 10.0) or 0.0) / 100.0
    adv = liq.get("adv_shares")
    if adv:
        cap = float(adv) * pct
    else:
        v = bars[i].get("v") or 0
        if not v:
            return None
        cap = float(v) * pct
    return max(0, int(cap))


def _entry_fill(bars: list[dict], i: int, side: str, cfg: dict, spread: float, seed: int) -> tuple[bool, float | None, str]:
    """Fill an entry order placed at bar i's open. Returns (filled, price, reason).

    MARKET fills at the open with slippage. LIMIT/STOP_* orders are evaluated
    against the entry bar's range; daily OHLC cannot sequence intrabar events,
    so STOP_LIMIT requires BOTH trigger and limit to be reachable on the bar
    (conservative) and unfilled orders expire (no fictitious queue fills).
    """
    order_type = str(cfg.get("entry_order", "MARKET")).upper()
    if order_type not in ENTRY_ORDER_TYPES:
        raise ValueError(f"unsupported entry_order {order_type}; available: {list(ENTRY_ORDER_TYPES)}")
    o, h, l = float(bars[i]["o"]), float(bars[i]["h"]), float(bars[i]["l"])
    buy = side == "LONG"
    if order_type == "MARKET":
        f = paper.simulate_fill("BUY" if buy else "SELL", 1, "MARKET", None, o, spread, seed + i)
        return bool(f["filled"]), (float(f["fill_price"]) if f["filled"] else None), "MARKET_AT_OPEN"
    if order_type == "LIMIT":
        pct = float(cfg.get("entry_limit_pct", 0.5)) / 100.0
        lp = o * (1 - pct) if buy else o * (1 + pct)
        if (buy and l <= lp) or (not buy and h >= lp):
            return True, lp, "LIMIT_FILL"
        return False, None, "LIMIT_NOT_REACHABLE"
    if order_type == "STOP_MARKET":
        pct = float(cfg.get("entry_stop_pct", 0.5)) / 100.0
        trig = o * (1 + pct) if buy else o * (1 - pct)
        if (buy and h >= trig) or (not buy and l <= trig):
            f = paper.simulate_fill("BUY" if buy else "SELL", 1, "MARKET", None, trig, spread, seed + i)
            return bool(f["filled"]), (float(f["fill_price"]) if f["filled"] else None), "STOP_TRIGGERED"
        return False, None, "STOP_NOT_TRIGGERED"
    # STOP_LIMIT: trigger then limit; both must be reachable on this bar
    spct = float(cfg.get("entry_stop_pct", 0.5)) / 100.0
    lpct = float(cfg.get("entry_limit_pct", 0.5)) / 100.0
    trig = o * (1 + spct) if buy else o * (1 - spct)
    lp = trig * (1 + lpct) if buy else trig * (1 - lpct)
    triggered = (buy and h >= trig) or (not buy and l <= trig)
    reachable = (buy and l <= lp) or (not buy and h >= lp)
    if triggered and reachable:
        return True, lp, "STOP_LIMIT_FILL"
    return False, None, "STOP_LIMIT_NOT_FILLED"


def _simulate(bars: list[dict], strategy: str, params: dict, cfg: dict,
              start_idx: int, end_idx: int, start_equity: float) -> dict:
    """Core event loop over bars[start_idx:end_idx].

    Event sequence per bar (daily OHLC; the intrabar path is unknowable):
      1. open-gap checks against protective barriers (stop/target);
      2. pending NEXT_OPEN / carried-partial exits fill at the open;
      3. intrabar protective STOP (risk before profit);
      4. pending LIMIT / STOP_MARKET / STOP_LIMIT exit orders (range fills,
         time-in-force expiry → market at the next open);
      5. intrabar TARGET;
      6. rule-exit signal computed on THIS close → queued (never same-close fill);
      7. entry order from the PRIOR bar's close signal fills at this open,
         then the ENTRY bar itself is evaluated for stop/target touches.
    """
    signal_fn = SIGNAL_FN[strategy]
    spread = float(cfg.get("spread_bps", 6.0))
    risk_pct = float(cfg.get("risk_pct_per_trade", 0.5)) / 100.0
    stop_pct = float(params.get("stop_pct", 3.0)) or 0.0
    target_pct = float(params.get("target_pct", 0.0)) or 0.0
    seed = int(cfg.get("seed", 7))
    fidelity = str(cfg.get("fidelity", "DAILY_OHLC")).upper()
    if fidelity not in SUPPORTED_FIDELITY:
        raise ValueError(
            f"FIDELITY_NOT_IMPLEMENTED: {fidelity}. This simulator implements "
            f"{list(SUPPORTED_FIDELITY)} only — daily bars cannot represent "
            "tick-level or order-book execution.")
    intrabar_policy = str(cfg.get("intrabar_policy", "CONSERVATIVE_STOP_FIRST")).upper()
    if intrabar_policy not in INTRABAR_POLICIES:
        raise ValueError(f"unknown intrabar_policy {intrabar_policy}; available: {list(INTRABAR_POLICIES)}")
    exec_policy = str(cfg.get("execution_policy", "NEXT_OPEN")).upper()
    if exec_policy not in EXECUTION_POLICIES:
        raise ValueError(f"unknown execution_policy {exec_policy}; available: {list(EXECUTION_POLICIES)}")
    liq = cfg.get("liquidity") or {}
    ttl = int(cfg.get("order_ttl_bars", 5))
    product = cfg.get("product", "INTRADAY")
    segment = cfg.get("segment", "EQ")
    capital = float(start_equity)
    equity_curve: list[dict] = []
    trades: list[dict] = []
    charges_total = 0.0
    slippage_total = 0.0
    entries_rejected = 0
    pos: dict | None = None

    def _record_close(i: int, px: float, fill_qty: int, reason: str, ambiguity: str | None,
                      slippage_rs: float = 0.0) -> None:
        nonlocal capital, charges_total, slippage_total
        assert pos is not None
        side = "SELL" if pos["side"] == "LONG" else "BUY"
        ch = paper.charges(side, fill_qty, px, product, segment, bars[i]["ts"][:10])
        direction = 1 if pos["side"] == "LONG" else -1
        gross = (px - pos["entry"]) * fill_qty * direction
        # Entry charges were deducted from cash AT ENTRY; allocate them to the
        # closing trade report proportionally to the ORIGINAL filled quantity so
        # partial closes never over-allocate. Cash only moves by gross - exit
        # charges here (no double-counting of entry charges).
        entry_charges_alloc = pos["entry_charges"] * (fill_qty / pos["orig_qty"])
        net = gross - ch["total"] - entry_charges_alloc
        capital += gross - ch["total"]
        charges_total += ch["total"]
        slippage_total += slippage_rs
        trades.append({
            "side": pos["side"], "qty": fill_qty,
            "entry_price": pos["entry"], "exit_price": px,
            "entry_ts": pos["entry_ts"], "exit_ts": bars[i]["ts"],
            "entry_bar": pos["entry_bar"], "exit_bar": i,
            "exit_reason": reason,
            "intrabar_ambiguity": ambiguity,
            "partial": fill_qty < pos["qty"],
            "remaining_qty": pos["qty"] - fill_qty if fill_qty < pos["qty"] else 0,
            "partial_entry": bool(pos.get("partial_entry")),
            "gross_pnl": round(gross, 2),
            "entry_charges": round(entry_charges_alloc, 2),
            "exit_charges": ch["total"],
            "charges": round(entry_charges_alloc + ch["total"], 2),
            "net_pnl": round(net, 2),
            "equity_after": round(capital, 2),
        })

    def close_pos(i: int, price: float, reason: str, ambiguity: str | None = None,
                  exact: bool = False) -> bool:
        """Close (possibly partially) at `price`. Returns True when fully flat.

        exact=True is used for LIMIT fills (a limit order fills at its limit
        price, with no additional market slippage)."""
        nonlocal pos
        if pos is None:
            return True
        qty = pos["qty"]
        fill_qty = qty
        cap = _liq_cap(bars, i, liq)
        if cap is not None and cap < qty:
            fill_qty = max(0, cap)
        if fill_qty <= 0:
            # no liquidity on this bar: carry the exit to the next bar
            pos["exit_pending"] = {"policy": "NEXT_OPEN", "reason": reason, "placed": i}
            return False
        side = "SELL" if pos["side"] == "LONG" else "BUY"
        if exact:
            px = float(price)
            slip = 0.0
        else:
            fill = paper.simulate_fill(side, fill_qty, "MARKET", None, price, spread, seed + i)
            px = float(fill["fill_price"])
            slip = float(fill["slippage_rs"])
        _record_close(i, px, fill_qty, reason, ambiguity, slip)
        if fill_qty < qty:
            pos["qty"] -= fill_qty
            pos["exit_pending"] = {"policy": "NEXT_OPEN", "reason": reason + "_PARTIAL_CARRY", "placed": i}
            return False
        pos = None
        return True

    def _place_rule_exit(i: int, c: float) -> None:
        nonlocal pos
        assert pos is not None
        long = pos["side"] == "LONG"
        if exec_policy == "MARKET_ON_CLOSE":
            if params.get("signal_timing") != "PRE_CLOSE":
                raise ValueError(
                    "MARKET_ON_CLOSE is not permitted for close-computed signals: the signal "
                    "uses this bar's close, so a fill at that same close is look-ahead. Use "
                    "NEXT_OPEN (default) or declare signal_timing=PRE_CLOSE for intraday signals.")
            close_pos(i, c, "RULE_EXIT_MOC")
            return
        if exec_policy == "NEXT_OPEN":
            pos["exit_pending"] = {"policy": "NEXT_OPEN", "reason": "RULE_EXIT", "placed": i}
            return
        if exec_policy == "LIMIT":
            pct = float(cfg.get("exit_limit_pct", 0.3)) / 100.0
            lp = c * (1 + pct) if long else c * (1 - pct)
            pos["exit_pending"] = {"policy": "LIMIT", "reason": "RULE_EXIT_LIMIT", "placed": i, "price": lp}
            return
        if exec_policy == "STOP_MARKET":
            pct = float(cfg.get("exit_stop_pct", 0.5)) / 100.0
            sp = c * (1 - pct) if long else c * (1 + pct)
            pos["exit_pending"] = {"policy": "STOP_MARKET", "reason": "RULE_EXIT_STOP", "placed": i, "price": sp}
            return
        # STOP_LIMIT
        spct = float(cfg.get("exit_stop_pct", 0.5)) / 100.0
        lpct = float(cfg.get("exit_limit_pct", 0.3)) / 100.0
        sp = c * (1 - spct) if long else c * (1 + spct)
        lp = sp * (1 - lpct) if long else sp * (1 + lpct)
        pos["exit_pending"] = {"policy": "STOP_LIMIT", "reason": "RULE_EXIT_STOP_LIMIT",
                               "placed": i, "price": sp, "limit": lp}

    def _fill_pending(i: int, o: float, h: float, l: float) -> None:
        """Attempt to fill a pending exit order on bar i's range."""
        nonlocal pos
        if pos is None or not pos.get("exit_pending"):
            return
        pend = pos["exit_pending"]
        long = pos["side"] == "LONG"
        policy = pend["policy"]
        expired = (i - int(pend["placed"])) >= ttl
        if policy == "NEXT_OPEN":
            pos["exit_pending"] = None
            close_pos(i, o, pend["reason"])
            return
        if policy == "LIMIT":
            lp = float(pend["price"])
            if (long and h >= lp) or (not long and l <= lp):
                pos["exit_pending"] = None
                close_pos(i, lp, pend["reason"], exact=True)
            elif expired:
                pos["exit_pending"] = None
                close_pos(i, o, pend["reason"] + "_TTL_MARKET")
            return
        if policy == "STOP_MARKET":
            sp = float(pend["price"])
            if (long and o <= sp) or (not long and o >= sp):
                pos["exit_pending"] = None
                close_pos(i, o, pend["reason"] + "_GAP")
            elif (long and l <= sp) or (not long and h >= sp):
                pos["exit_pending"] = None
                close_pos(i, sp, pend["reason"])
            elif expired:
                pos["exit_pending"] = None
                close_pos(i, o, pend["reason"] + "_TTL_MARKET")
            return
        if policy == "STOP_LIMIT":
            sp, lp = float(pend["price"]), float(pend["limit"])
            if (long and l <= lp) or (not long and h >= lp):
                pos["exit_pending"] = None
                close_pos(i, lp, pend["reason"], exact=True)
            elif expired:
                pos["exit_pending"] = None
                close_pos(i, o, pend["reason"] + "_TTL_MARKET")
            return
        raise ValueError(f"unknown pending exit policy {policy}")

    for i in range(start_idx, min(end_idx, len(bars))):
        b = bars[i]
        o, h, l, c = float(b["o"]), float(b["h"]), float(b["l"]), float(b["c"])

        # ── 1-6. manage an open position against THIS bar ──
        if pos is not None:
            long = pos["side"] == "LONG"
            stop, target = pos["stop"], pos["target"]
            # 1. protective barrier gapped through at the open → honest open fill
            if stop > 0 and ((long and o <= stop) or (not long and o >= stop)):
                pos["exit_pending"] = None
                close_pos(i, o, "STOP_GAP")
            elif target > 0 and ((long and o >= target) or (not long and o <= target)):
                pos["exit_pending"] = None
                close_pos(i, o, "TARGET_GAP")
            else:
                # 2. pending NEXT_OPEN exit (rule exit / partial remainder) at the open
                if pos.get("exit_pending") and pos["exit_pending"]["policy"] == "NEXT_OPEN":
                    _fill_pending(i, o, h, l)
                # 3. intrabar protective STOP (risk before profit; only when no
                #    exit order is already working — a working order expresses
                #    the exit decision)
                if pos is not None and not pos.get("exit_pending"):
                    stop_hit = stop > 0 and ((long and l <= stop) or (not long and h >= stop))
                    target_hit = target > 0 and ((long and h >= target) or (not long and l <= target))
                    if stop_hit and target_hit:
                        if intrabar_policy == "CONSERVATIVE_STOP_FIRST":
                            close_pos(i, stop, "STOP", ambiguity="BOTH_BARRIERS_STOP_FIRST")
                        else:
                            close_pos(i, target, "TARGET", ambiguity="BOTH_BARRIERS_TARGET_FIRST")
                    elif stop_hit:
                        close_pos(i, stop, "STOP")
                # 4. pending LIMIT / STOP_MARKET / STOP_LIMIT exit orders (range fills)
                if pos is not None and pos.get("exit_pending"):
                    _fill_pending(i, o, h, l)
                # 5. intrabar TARGET
                if pos is not None and not pos.get("exit_pending"):
                    target_hit = target > 0 and ((long and h >= target) or (not long and l <= target))
                    if target_hit:
                        close_pos(i, target, "TARGET")
                # 6. rule-exit signal on THIS close → queued for the next open
                if pos is not None and not pos.get("exit_pending"):
                    if _exit_rules(bars, i, pos, params) == 0:
                        _place_rule_exit(i, c)

        # ── 7. entry: prior bar's close signal → order at THIS open ──
        if pos is None and i > start_idx:
            sig = signal_fn(bars, i - 1, params)
            if sig != 0:
                side = "LONG" if sig > 0 else "SHORT"
                filled, entry_raw, entry_reason = _entry_fill(bars, i, side, cfg, spread, seed)
                if not filled or entry_raw is None:
                    entries_rejected += 1
                else:
                    entry = float(entry_raw)
                    stop = entry * (1 - stop_pct / 100.0) if side == "LONG" else (entry * (1 + stop_pct / 100.0) if stop_pct else 0)
                    # direction-correct targets: long target ABOVE entry, short target BELOW
                    target = 0.0
                    if target_pct:
                        target = entry * (1 + target_pct / 100.0) if side == "LONG" else entry * (1 - target_pct / 100.0)
                    per_share_risk = abs(entry - stop) if stop > 0 else max(entry * 0.01, 0.5)
                    risk_budget = capital * risk_pct
                    qty = int(risk_budget / per_share_risk) if per_share_risk > 0 else 0
                    max_notional = capital * float(cfg.get("max_deploy_pct", 90.0)) / 100.0
                    qty = min(qty, int(max_notional / entry))
                    cap = _liq_cap(bars, i, liq)
                    partial_entry = False
                    if cap is not None and cap < qty:
                        qty = max(0, cap)
                        partial_entry = True
                    if qty >= 1:
                        ch = paper.charges("BUY" if sig > 0 else "SELL", qty, entry,
                                           product, segment, b["ts"][:10])
                        capital -= ch["total"]
                        charges_total += ch["total"]
                        slippage_total += abs(entry - float(b["o"])) * qty
                        pos = {"side": side, "qty": qty, "orig_qty": qty, "entry": entry,
                               "entry_ts": b["ts"], "entry_bar": i, "stop": round(stop, 2),
                               "target": round(target, 2), "entry_charges": ch["total"],
                               "partial_entry": partial_entry, "exit_pending": None}
                        # entry-day barrier evaluation: the entry bar itself can stop us out
                        long = side == "LONG"
                        stop_hit = stop > 0 and ((long and l <= stop) or (not long and h >= stop))
                        target_hit = target > 0 and ((long and h >= target) or (not long and l <= target))
                        if stop_hit and target_hit:
                            if intrabar_policy == "CONSERVATIVE_STOP_FIRST":
                                close_pos(i, stop, "STOP", ambiguity="BOTH_BARRIERS_STOP_FIRST")
                            else:
                                close_pos(i, target, "TARGET", ambiguity="BOTH_BARRIERS_TARGET_FIRST")
                        elif stop_hit:
                            close_pos(i, stop, "STOP")
                        elif target_hit:
                            close_pos(i, target, "TARGET")
                    else:
                        entries_rejected += 1

        # mark-to-market equity at this bar's close
        mtm = capital
        if pos is not None:
            mtm += (c - pos["entry"]) * pos["qty"] * (1 if pos["side"] == "LONG" else -1)
        equity_curve.append({"ts": b["ts"], "equity": round(mtm, 2)})

    # ── end-of-period liquidation BEFORE the final equity point, so the
    # simulation's final equity and the metrics' final equity agree exactly ──
    last_i = min(end_idx, len(bars)) - 1
    if pos is not None and last_i >= start_idx:
        close_pos(last_i, float(bars[last_i]["c"]), "END_OF_TEST")
        if equity_curve:
            equity_curve[-1]["equity"] = round(capital, 2)

    metrics = _metrics(trades, equity_curve, start_equity)
    return {"trades": trades, "equity_curve": equity_curve, **metrics,
            "start_idx": start_idx,
            "final_equity": round(capital, 2), "charges_total": round(charges_total, 2),
            "slippage_total": round(slippage_total, 2), "entries_rejected": entries_rejected}


def _metrics(trades: list[dict], curve: list[dict], start_equity: float) -> dict:
    n = len(trades)
    pnls = [t["net_pnl"] for t in trades]
    wins = [p for p in pnls if p > 0]
    losses = [p for p in pnls if p < 0]
    gross_win = sum(wins)
    gross_loss = abs(sum(losses))
    win_rate = len(wins) / n * 100 if n else 0.0
    profit_factor = gross_win / gross_loss if gross_loss > 0 else (None if gross_win == 0 else float("inf"))
    expectancy = sum(pnls) / n if n else 0.0
    final = curve[-1]["equity"] if curve else start_equity
    net_return_pct = (final - start_equity) / start_equity * 100 if start_equity else 0.0
    # max drawdown on the daily equity curve
    peak = start_equity
    max_dd = 0.0
    for p in curve:
        v = p["equity"]
        peak = max(peak, v)
        if peak > 0:
            dd = (peak - v) / peak * 100
            max_dd = max(max_dd, dd)
    # daily returns from the curve for Sharpe/Sortino
    rets = []
    prev = start_equity
    for p in curve:
        if prev > 0:
            rets.append(p["equity"] / prev - 1)
        prev = p["equity"]
    if len(rets) > 1:
        mean = sum(rets) / len(rets)
        var = sum((r - mean) ** 2 for r in rets) / (len(rets) - 1)
        sd = math.sqrt(max(var, 1e-18))
        downside = [r for r in rets if r < 0]
        dsd = math.sqrt(sum(r ** 2 for r in downside) / len(downside)) if downside else 0.0
        sharpe = mean / sd * math.sqrt(ANNUALISATION_DAYS) if sd > 0 else None
        sortino = mean / dsd * math.sqrt(ANNUALISATION_DAYS) if dsd > 0 else None
    else:
        sharpe = sortino = None
    # ── monthly buckets: month-end equity vs prior month-end equity ──
    # Correct calendar attribution: a month's return uses the LAST equity point
    # of that month, never the first point of the following month.
    monthly: dict[str, float] = {}
    last_eq_by_month: dict[str, float] = {}
    for p in curve:
        last_eq_by_month[p["ts"][:7]] = p["equity"]
    prev = start_equity
    for m in sorted(last_eq_by_month):
        monthly[m] = round((last_eq_by_month[m] - prev) / prev * 100, 2) if prev else 0.0
        prev = last_eq_by_month[m]
    r_multiple = [t["net_pnl"] / max(1e-9, abs(t.get("entry_price", 1) * t.get("qty", 1)) * 0.01) for t in trades]
    # ── Module C performance metrics: CAGR, net profit, recovery factor, exposure ──
    net_profit_rs = final - start_equity
    cagr_pct = None
    try:
        from datetime import datetime as _dt
        if curve and len(curve) >= 2:
            t0 = _dt.fromisoformat(str(curve[0]["ts"]).replace("Z", "+00:00"))
            t1 = _dt.fromisoformat(str(curve[-1]["ts"]).replace("Z", "+00:00"))
            span_days = (t1 - t0).total_seconds() / 86400.0
            if span_days > 0 and final > 0 and start_equity > 0:
                cagr_pct = round(((final / start_equity) ** (365.25 / span_days) - 1.0) * 100.0, 2)
    except Exception:
        cagr_pct = None
    recovery_factor = round(net_return_pct / max_dd, 3) if max_dd > 0 else None
    exposed: set[int] = set()
    for t in trades:
        try:
            a, b = int(t.get("entry_bar")), int(t.get("exit_bar"))
        except (TypeError, ValueError):
            continue
        exposed.update(range(max(a, 0), max(b, a) + 1))
    exposure_pct = round(min(100.0, len(exposed) / max(len(curve), 1) * 100.0), 1) if curve else None
    return {
        "n_trades": n,
        "win_rate_pct": round(win_rate, 2),
        "profit_factor": round(profit_factor, 3) if profit_factor not in (None,) and profit_factor != float("inf") else None,
        "expectancy_rs": round(expectancy, 2),
        "net_profit_rs": round(net_profit_rs, 2),
        "net_return_pct": round(net_return_pct, 3),
        "cagr_pct": cagr_pct,
        "max_drawdown_pct": round(max_dd, 2),
        "recovery_factor": recovery_factor,
        "exposure_pct": exposure_pct,
        "sharpe": round(sharpe, 3) if sharpe is not None else None,
        "sortino": round(sortino, 3) if sortino is not None else None,
        "avg_win": round(sum(wins) / len(wins), 2) if wins else 0.0,
        "avg_loss": round(sum(losses) / len(losses), 2) if losses else 0.0,
        "monthly_returns_pct": monthly,
        "final_equity": round(final, 2),
        "metrics_note": ("CAGR annualises the segment's equity span; exposure is the share of "
                         "bars with an open position; recovery factor = net return / max drawdown."),
    }


def _segment_view(sim: dict, bars: list[dict], s: int, e: int, seg_start_equity: float) -> dict:
    """Metrics for bars [s, e) as a view of one continuous simulation."""
    trades = [t for t in sim["trades"] if s <= t["entry_bar"] < e]
    lo = s - sim["start_idx"]
    hi = max(lo, e - sim["start_idx"])
    curve = sim["equity_curve"][lo:hi]
    m = _metrics(trades, curve, seg_start_equity)
    return {k: m[k] for k in ("n_trades", "net_return_pct", "win_rate_pct", "max_drawdown_pct",
                              "sharpe", "sortino", "profit_factor", "expectancy_rs",
                              "avg_win", "avg_loss", "cagr_pct", "net_profit_rs",
                              "recovery_factor", "exposure_pct")}


def run(bars: list[dict], strategy: str, params: dict | None = None,
        config: dict | None = None) -> dict:
    """Run a strategy backtest with chronological train/test split.

    bars: [{ts, o, h, l, c, v}] oldest→newest, DAILY (1d) closed bars from a
    labeled source (MOCK history or real EOD). config: {capital, risk_pct_per_trade,
    spread_bps, product, max_deploy_pct, train_split_pct, folds, seed,
    evaluation_mode, execution_policy, fidelity, intrabar_policy, liquidity,
    entry_order, order_ttl_bars, data_source, data_license}.
    """
    if strategy not in SIGNAL_FN:
        raise ValueError(f"unknown strategy {strategy}; available: {sorted(SIGNAL_FN)}")
    p = dict(STRATEGIES[strategy])
    p.update(params or {})
    p["strategy"] = strategy
    cfg = {
        "capital": 100000.0, "risk_pct_per_trade": 0.5, "spread_bps": 6.0,
        "product": "INTRADAY", "max_deploy_pct": 90.0, "train_split_pct": 70.0,
        "folds": 3, "seed": 7,
    }
    cfg.update(config or {})
    evaluation_mode = str(cfg.get("evaluation_mode", "INDEPENDENT")).upper()
    if evaluation_mode not in EVALUATION_MODES:
        raise ValueError(f"unknown evaluation_mode {evaluation_mode}; available: {list(EVALUATION_MODES)}")
    capital = float(cfg["capital"])
    min_bars = 80
    # data-quality guard: drop malformed bars (non-positive or inverted OHLC).
    # The count is reported honestly — never silently repaired.
    clean: list[dict] = []
    dropped = 0
    for b in bars:
        try:
            o, h, l, c = float(b["o"]), float(b["h"]), float(b["l"]), float(b["c"])
            if o <= 0 or h <= 0 or l <= 0 or c <= 0 or h < max(o, c) or l > min(o, c) or h < l:
                dropped += 1
                continue
            clean.append(b)
        except (KeyError, TypeError, ValueError):
            dropped += 1
    bars = clean
    if not bars or len(bars) < min_bars:
        raise ValueError(f"INSUFFICIENT_DATA: need ≥{min_bars} valid daily bars, got {len(bars or [])} ({dropped} malformed dropped)")

    split = int(len(bars) * float(cfg["train_split_pct"]) / 100.0)
    split = max(min_bars, min(split, len(bars) - 10))
    n_folds = max(1, int(cfg["folds"]))

    if evaluation_mode == "CONTINUOUS":
        # One chronological pass: cash and positions carry across every boundary.
        full = _simulate(bars, strategy, p, cfg, 0, len(bars), capital)
        train_equity_base = capital
        test_base = full["equity_curve"][split - 1]["equity"] if split - 1 < len(full["equity_curve"]) else capital
        train = _segment_view(full, bars, 0, split, train_equity_base)
        test = _segment_view(full, bars, split, len(bars), test_base)
        test_trades = [t for t in full["trades"] if t["entry_bar"] >= split][-20:]
        test_curve = full["equity_curve"][split:][-120:]
        test_monthly = _metrics([t for t in full["trades"] if t["entry_bar"] >= split],
                               full["equity_curve"][split:], test_base)["monthly_returns_pct"]
        folds_out = []
        oos_len = len(bars) - split
        if oos_len >= 30:
            fold_size = oos_len // n_folds
            for k in range(n_folds):
                s = split + k * fold_size
                e = split + (k + 1) * fold_size if k < n_folds - 1 else len(bars)
                base = full["equity_curve"][s - 1]["equity"]
                view = _segment_view(full, bars, s, e, base)
                folds_out.append({
                    "fold": k + 1, "from_ts": bars[s]["ts"][:10], "to_ts": bars[e - 1]["ts"][:10],
                    "n_trades": view["n_trades"], "net_return_pct": view["net_return_pct"],
                    "win_rate_pct": view["win_rate_pct"], "max_drawdown_pct": view["max_drawdown_pct"],
                    "capital_base": "continuous",
                })
        charges_total = full["charges_total"]
        slippage_total = full["slippage_total"]
    else:
        train = _simulate(bars, strategy, p, cfg, 0, split, capital)
        test = _simulate(bars, strategy, p, cfg, split, len(bars), capital)
        test_trades = test["trades"][-20:]
        test_curve = test["equity_curve"][-120:]
        test_monthly = test["monthly_returns_pct"]
        folds_out = []
        oos_len = len(bars) - split
        if oos_len >= 30:
            fold_size = oos_len // n_folds
            for k in range(n_folds):
                s = split + k * fold_size
                e = split + (k + 1) * fold_size if k < n_folds - 1 else len(bars)
                seg = _simulate(bars, strategy, p, cfg, s, e, capital)
                folds_out.append({
                    "fold": k + 1, "from_ts": bars[s]["ts"][:10], "to_ts": bars[e - 1]["ts"][:10],
                    "n_trades": seg["n_trades"], "net_return_pct": seg["net_return_pct"],
                    "win_rate_pct": seg["win_rate_pct"], "max_drawdown_pct": seg["max_drawdown_pct"],
                    "capital_base": "independent",
                })
        charges_total = round(train["charges_total"] + test["charges_total"], 2)
        slippage_total = round(train["slippage_total"] + test["slippage_total"], 2)

    bh_entry = float(bars[split]["o"])
    bh_exit = float(bars[-1]["c"])
    buy_hold_pct = (bh_exit - bh_entry) / bh_entry * 100

    _SUMMARY_KEYS = ("n_trades", "net_return_pct", "win_rate_pct", "max_drawdown_pct",
                     "sharpe", "sortino", "profit_factor", "expectancy_rs", "avg_win", "avg_loss",
                     "cagr_pct", "net_profit_rs", "recovery_factor", "exposure_pct")
    train_summary = {k: train[k] for k in _SUMMARY_KEYS}
    test_summary = {k: test[k] for k in _SUMMARY_KEYS}
    continuous_summary = None
    if evaluation_mode == "CONTINUOUS":
        continuous_summary = {
            "final_equity": full["final_equity"],
            "net_return_pct": full["net_return_pct"],
            "n_trades": full["n_trades"],
            "max_drawdown_pct": full["max_drawdown_pct"],
            "charges_total": full["charges_total"],
            "note": "single chronological pass — cash and positions carry across every segment boundary",
        }
    return {
        "strategy": strategy,
        "params": {k: v for k, v in p.items() if k != "strategy"},
        "config": cfg,
        "evaluation_mode": evaluation_mode,
        "bars_used": len(bars),
        "bars_dropped_malformed": dropped,
        "from_ts": bars[0]["ts"][:10],
        "to_ts": bars[-1]["ts"][:10],
        "train": train_summary,
        "test": test_summary,
        "test_trades": test_trades,
        "test_equity_curve_tail": test_curve,
        "test_monthly_returns_pct": test_monthly,
        "folds": folds_out,
        "continuous": continuous_summary,
        "buy_hold_test_pct": round(buy_hold_pct, 2),
        "charges_total": charges_total,
        "slippage_total": slippage_total,
        "execution": {
            "fidelity": str(cfg.get("fidelity", "DAILY_OHLC")).upper(),
            "data_resolution": str(cfg.get("data_resolution", "1d")),
            "execution_policy": str(cfg.get("execution_policy", "NEXT_OPEN")).upper(),
            "intrabar_ambiguity_policy": str(cfg.get("intrabar_policy", "CONSERVATIVE_STOP_FIRST")).upper(),
            "entry_order": str(cfg.get("entry_order", "MARKET")).upper(),
            "slippage_model": "half-spread + 2-5bps impact + seeded jitter (paper.simulate_fill)",
            "commission_model": "date-aware statutory schedule (paper.charges): "
                                + str(cfg.get("product", "INTRADAY")) + "/" + str(cfg.get("segment", "EQ")),
            "limit_order_assumptions": "fills only when the bar range reaches the limit; unfilled orders expire after order_ttl_bars",
            "data_source": str(cfg.get("data_source", "unspecified")),
            "data_license": str(cfg.get("data_license", "unspecified")),
            "note": "DAILY_OHLC research simulation — intrabar path is unknowable; "
                    "this is NOT tick-level or order-book execution.",
        },
        "note": ("SIMULATED history — next-bar execution, date-aware statutory charges, spread slippage. "
                 "Single-symbol test: no survivorship-bias adjustment. Past performance does NOT guarantee "
                 "future results; never deploy on live capital without owner approval."),
        "simulated": True,
    }
