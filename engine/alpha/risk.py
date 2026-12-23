"""DETERMINISTIC RISK ENGINE — the only authority that disposes trades.

Pure functions. No I/O. No randomness. No clock reads (time injected).
No LLM involvement is possible: agents may *propose*, this engine *disposes*.

Guarantees (asserted by tests):
  * position size is fixed-fractional risk based — never increases after losses
    (no martingale, no revenge trading);
  * no trade can exceed per-trade risk, daily-loss, weekly-drawdown, exposure,
    sector, position-count or order-rate limits;
  * the kill switch blocks everything when engaged;
  * leverage is rejected whenever `leverage_enabled` is false (and v1 has no
    code path that sets it true).
"""
from __future__ import annotations

import math
from typing import Any


def _f(x, default=0.0) -> float:
    try:
        v = float(x)
        return v if not math.isnan(v) else default
    except (TypeError, ValueError):
        return default


def position_size(capital: float, risk_pct: float, entry: float, stop: float,
                  lot: int = 1, max_notional: float | None = None) -> dict:
    """Fixed-fractional sizing. Long or short inferred from entry vs stop."""
    capital, risk_pct = _f(capital), _f(risk_pct)
    entry, stop = _f(entry), _f(stop)
    lot = max(int(lot), 1)
    per_share_risk = abs(entry - stop)
    if entry <= 0 or per_share_risk <= 0:
        return {"qty": 0, "reason": "INVALID_ENTRY_OR_STOP", "risk_amount": 0.0, "notional": 0.0}
    risk_amount = capital * risk_pct / 100.0
    raw_qty = risk_amount / per_share_risk
    qty = int(math.floor(raw_qty / lot)) * lot
    if max_notional is not None:
        qty = min(qty, int(math.floor(_f(max_notional) / entry / lot)) * lot)
    if qty < 0:
        qty = 0
    return {
        "qty": int(qty),
        "risk_amount": round(_f(qty) * per_share_risk, 2),
        "notional": round(_f(qty) * entry, 2),
        "per_share_risk": round(per_share_risk, 4),
    }


def _exposure(positions: list[dict]) -> dict:
    """returns {"by_symbol": {...}, "by_sector": {...}, "gross_notional": x}"""
    by_symbol: dict[str, float] = {}
    by_sector: dict[str, float] = {}
    gross = 0.0
    for p in positions or []:
        notional = abs(_f(p.get("qty")) * _f(p.get("last", p.get("avg"))))
        by_symbol[p.get("symbol", "?")] = by_symbol.get(p.get("symbol", "?"), 0.0) + notional
        by_sector[p.get("sector", "UNKNOWN")] = by_sector.get(p.get("sector", "UNKNOWN"), 0.0) + notional
        gross += notional
    return {"by_symbol": by_symbol, "by_sector": by_sector, "gross_notional": gross}


def evaluate_trade(config: dict, account: dict, proposal: dict) -> dict:
    """The full deterministic gate. Returns verdict + per-check details.

    config: RiskConfig row (JSON). account: {equity, cash, positions[], today_pnl,
            week_pnl, consecutive_loss_days, daily_orders_count}
    proposal: {symbol, sector, side BUY|SELL, entry, stop, target1, lot,
               event_within_hours (nullable), ref_price}
    """
    checks: list[dict] = []

    def check(name: str, passed: bool, detail: str) -> None:
        checks.append({"name": name, "passed": bool(passed), "detail": detail})

    # ── NUMERIC SAFETY (audit §8.1): reject, never silently default ──────────
    # NaN, ±inf, non-positive prices and incoherent quantities are REJECTED.
    # The legacy _f() coercion stays for backwards-compatible fields, but the
    # gate below fails closed on any non-finite proposal value.
    numeric_bad: list[str] = []

    def _num_ok(value) -> bool:
        try:
            v = float(value)
        except (TypeError, ValueError):
            return False
        return math.isfinite(v)

    for field in ("entry", "stop", "target1", "ref_price", "qty"):
        if field in proposal and proposal[field] is not None:
            if not _num_ok(proposal[field]):
                numeric_bad.append(f"{field}={proposal[field]!r} is not finite")
    for field in ("entry", "stop"):
        if _num_ok(proposal.get(field)) and float(proposal[field]) <= 0:
            numeric_bad.append(f"{field} must be positive")
    # non-finite account/config values are REJECTED (they previously slipped
    # through the positivity check or crashed downstream int() conversions)
    if account.get("equity") is not None and not _num_ok(account.get("equity")):
        numeric_bad.append(f"equity={account.get('equity')!r} is not finite")
    if config.get("capital") is not None and not _num_ok(config.get("capital")):
        numeric_bad.append(f"capital={config.get('capital')!r} is not finite")
    for field in ("today_pnl", "week_pnl"):
        if account.get(field) is not None and not _num_ok(account.get(field)):
            numeric_bad.append(f"account {field} is not finite")
    if _num_ok(account.get("equity")) and float(account.get("equity")) <= 0:
        numeric_bad.append("account equity must be positive")
    if _num_ok(config.get("capital")) and float(config.get("capital")) < 0:
        numeric_bad.append("risk capital must be non-negative")
    if "qty" in proposal and proposal["qty"] is not None and _num_ok(proposal["qty"]):
        q = float(proposal["qty"])
        if q <= 0 or not q.is_integer():
            numeric_bad.append("qty must be a positive whole number")
    lot_raw = proposal.get("lot", 1)
    if not _num_ok(lot_raw) or float(lot_raw) < 1 or not float(lot_raw).is_integer():
        numeric_bad.append(f"lot size must be a positive integer, got {lot_raw!r}")
    # order side is a closed vocabulary — anything else is invalid (ROBOT, ""…)
    side_raw = str(proposal.get("side", "")).upper()
    if side_raw not in ("BUY", "SELL"):
        numeric_bad.append(f"side={proposal.get('side')!r} is not BUY or SELL")
    # tick-size coherence (optional): prices must be multiples of the tick
    tick = proposal.get("tick_size")
    if tick is not None and _num_ok(tick) and float(tick) > 0:
        for field in ("entry", "stop", "target1"):
            v = proposal.get(field)
            if _num_ok(v) and float(v) > 0:
                steps = float(v) / float(tick)
                if abs(steps - round(steps)) > 1e-6:
                    numeric_bad.append(f"{field}={v} is not a multiple of tick size {tick}")
    check("NUMERIC_VALIDITY", not numeric_bad,
          "all numeric inputs finite and coherent" if not numeric_bad else "; ".join(numeric_bad))
    if numeric_bad:
        return {"verdict": "REJECTED", "checks": checks, "halts": ["NUMERIC_INVALID"],
                "qty": 0, "sizing": {"qty": 0, "reason": "NUMERIC_INVALID"},
                "note": "proposal rejected: non-finite or incoherent numeric inputs (fail-closed)"}

    # stale risk inputs: a proposal priced off a stale reference is rejected
    # when the caller labels its age (minutes) and the config sets a max age
    ref_age = proposal.get("ref_price_age_minutes")
    max_age = config.get("max_ref_price_age_minutes")
    if ref_age is not None and max_age is not None and _num_ok(ref_age) and _num_ok(max_age):
        fresh = float(ref_age) <= float(max_age)
        check("RISK_INPUT_FRESHNESS", fresh,
              f"reference price age {float(ref_age):.0f}m vs max {float(max_age):.0f}m")
    else:
        check("RISK_INPUT_FRESHNESS", True, "no labeled reference age supplied (research mode)")

    equity = max(_f(account.get("equity"), _f(config.get("capital"))), 1e-9)
    side = str(proposal.get("side", "BUY")).upper()
    entry = _f(proposal.get("entry"))
    stop = _f(proposal.get("stop"))
    target1 = _f(proposal.get("target1"))
    lot = max(int(_f(proposal.get("lot"), 1)), 1)

    # --- hard system state ----------------------------------------------
    trading_ok = bool(config.get("trading_enabled", True)) and not bool(config.get("kill_switch", False))
    check("SYSTEM_TRADING_ENABLED", trading_ok,
          "kill switch engaged: " + str(config.get("kill_switch_reason") or "unknown")
          if not trading_ok else "trading enabled")
    check("LEVERAGE_DISABLED", not bool(proposal.get("leverage", False)) and not bool(config.get("leverage_enabled", False)),
          "leverage is not permitted in v1 (config and proposal must both disable it)")

    # --- account-level halts ---------------------------------------------
    daily_limit = equity * _f(config.get("daily_loss_limit_pct", 1.5)) / 100.0
    week_limit = equity * _f(config.get("weekly_dd_limit_pct", 6.0)) / 100.0
    daily_breach = _f(account.get("today_pnl")) <= -daily_limit
    weekly_breach = _f(account.get("week_pnl")) <= -week_limit
    consec_halt = int(_f(account.get("consecutive_loss_days"))) >= int(_f(config.get("consecutive_loss_days_halt", 3)))
    check("DAILY_LOSS_LIMIT", not daily_breach,
          f"today P&L {_f(account.get('today_pnl')):.0f} vs limit -{daily_limit:.0f}")
    check("WEEKLY_DRAWDOWN", not weekly_breach,
          f"week P&L {_f(account.get('week_pnl')):.0f} vs limit -{week_limit:.0f}")
    check("CONSECUTIVE_LOSS_DAYS", not consec_halt,
          f"{int(_f(account.get('consecutive_loss_days')))} consecutive losing days vs halt "
          f"{int(_f(config.get('consecutive_loss_days_halt', 3)))}")
    check("DAILY_ORDER_RATE", int(_f(account.get("daily_orders_count"))) < int(_f(config.get("max_daily_orders", 10))),
          f"{int(_f(account.get('daily_orders_count')))} orders today vs max {int(_f(config.get('max_daily_orders', 10)))}")

    # consecutive LOSING TRADES (per-trade streak, distinct from loss-days):
    # a streak of losers blocks NEW entries — a circuit breaker against revenge trading.
    streak = int(_f(account.get("consecutive_loss_trades")))
    streak_halt = int(_f(config.get("consecutive_loss_trades_halt", 5)))
    check("CONSECUTIVE_LOSS_TRADES", streak < streak_halt,
          f"{streak} consecutive losing trades vs entry-halt {streak_halt}")
    halts = []
    if daily_breach:
        halts.append("DAILY_LOSS_LIMIT_BREACH")
    if weekly_breach:
        halts.append("WEEKLY_DRAWDOWN_BREACH")
    if consec_halt:
        halts.append("CONSECUTIVE_LOSS_DAYS_HALT")

    # --- event window ------------------------------------------------------
    ev_hours = proposal.get("event_within_hours")
    if ev_hours is not None:
        ev_hours_f = _f(ev_hours, 1e9)
        block = ev_hours_f <= _f(config.get("event_block_hours_before", 4))
        check("EVENT_WINDOW", not block,
              f"nearest high-impact event in {ev_hours_f:.1f}h (block window "
              f"{_f(config.get('event_block_hours_before', 4))}h)")

    # --- liquidity (audit §8.3): missing ADV must not silently vanish --------
    adv = proposal.get("adv_volume")
    adv_stale = bool(proposal.get("adv_stale"))
    live_eligible = (str(proposal.get("execution_mode", "")).upper() == "LIVE_ELIGIBLE"
                     or bool(config.get("require_liquidity_data")))
    if adv and not adv_stale and _num_ok(adv) and float(adv) > 0:
        part_cap = _f(config.get("max_adv_participation_pct", 1.0))
        # sized qty (computed below) cannot exceed participation cap of ADV
        adv_cap_qty = float(adv) * part_cap / 100.0
        adv_qty_cap = int(max(0, math.floor(adv_cap_qty)))
        check("LIQUIDITY_DATA", True,
              f"ADV {float(adv):,.0f} labeled; participation cap {part_cap:.2f}% → max {adv_qty_cap} units")
    elif live_eligible:
        # FAIL CLOSED in live-eligible modes: unlabeled or stale liquidity
        # means the trade cannot be sized honestly — reject, never guess.
        adv_qty_cap = None
        check("LIQUIDITY_DATA", False,
              "live-eligible proposal has no fresh labeled ADV — entry rejected (fail-closed); "
              "an explicit owner-approved conservative policy is required to proceed")
        return {"verdict": "REJECTED", "checks": checks, "halts": ["LIQUIDITY_DATA_REQUIRED"],
                "qty": 0, "sizing": {"qty": 0, "reason": "LIQUIDITY_DATA_REQUIRED"},
                "note": "proposal rejected: missing or stale liquidity data in a live-eligible context"}
    else:
        # research/paper default: no ADV → explicitly documented conservative
        # policy (single-stock cap still applies); never silently ignored
        adv_qty_cap = None
        check("LIQUIDITY_DATA", True,
              "no labeled ADV supplied — research/paper mode applies the single-stock "
              "notional cap as the conservative liquidity policy (live-eligible modes reject)")

    # --- correlation group (sector treated as the deterministic proxy) ------
    corr_group = proposal.get("correlation_group")
    if corr_group is not None:
        same = sum(1 for p in (account.get("positions") or [])
                   if p.get("correlation_group", p.get("sector")) == corr_group)
        corr_cap = int(_f(config.get("max_correlated_positions", 3)))
        check("CORRELATION_GROUP", same + 1 <= corr_cap,
              f"{same} open position(s) in correlation group '{corr_group}' + this = {same + 1} vs cap {corr_cap}")

    # --- volatility / gap risk ----------------------------------------------
    atr_pct = proposal.get("atr_pct")
    if atr_pct is not None:
        max_atr = _f(config.get("max_atr_entry_pct", 8.0))
        check("VOLATILITY_REGIME", _f(atr_pct) <= max_atr,
              f"ATR {atr_pct:.2f}% of price vs entry cap {max_atr:.1f}% (gap-risk control)")
    if proposal.get("gap_risk_flag") and bool(config.get("gap_event_block", True)):
        check("GAP_EVENT_RISK", False,
              "high-impact event inside the gap window — new entries blocked")

    # --- trade geometry (master-prompt §6) -----------------------------------
    # Long:  Stop < Entry < Target    Short:  Target < Entry < Stop
    # A target on the WRONG side of entry was previously accepted (its |distance|
    # fed the R:R ratio as if it were profit). Explicitly supported special cases
    # must declare an alternative model — they are never silently accepted.
    long = side == "BUY"
    valid_geom = (entry > 0 and stop > 0)
    target_wrong_side = False
    if long:
        valid_geom = valid_geom and stop < entry
        if target1 > 0:
            valid_geom = valid_geom and target1 > entry
            target_wrong_side = target1 <= entry
    else:
        valid_geom = valid_geom and stop > entry
        if target1 > 0:
            valid_geom = valid_geom and target1 < entry
            target_wrong_side = target1 >= entry
    geom_detail = ("long: stop < entry < target" if long else "short: target < entry < stop")
    if target_wrong_side:
        geom_detail += " — target on the WRONG side of entry (alternative models must be declared explicitly)"
    check("GEOMETRY", valid_geom, geom_detail)

    rr = None
    if valid_geom and target1 > 0:
        risk_leg = abs(entry - stop)
        reward_leg = abs(target1 - entry)
        rr = round(reward_leg / risk_leg, 3) if risk_leg > 0 else None
        min_rr = _f(config.get("min_risk_reward", 1.2))
        check("MIN_RISK_REWARD", rr is not None and rr >= min_rr,
              f"R:R {rr} vs required >= {min_rr}")
    elif valid_geom:
        check("MIN_RISK_REWARD", False, "target1 missing — cannot validate risk/reward")

    # --- sizing (fixed fractional, never loss-inflating) ---------------------
    # Risk-based qty, then reduced (never increased) to respect the single-stock
    # exposure cap — deterministic cap-adjusted sizing.
    sizing = position_size(equity, _f(config.get("max_risk_per_trade_pct", 0.5)), entry, stop,
                           lot=lot, max_notional=equity)  # leverage disabled: notional capped at equity
    qty = sizing["qty"]
    cap_notional = equity * _f(config.get("max_single_stock_pct", 10)) / 100.0
    cap_qty = int(math.floor(cap_notional / entry / lot)) * lot if entry > 0 else 0
    sized_down = False
    if cap_qty >= 0 and qty > cap_qty:
        qty = cap_qty
        sized_down = True
    if adv_qty_cap is not None and qty > adv_qty_cap:
        qty = adv_qty_cap
        sized_down = True
    per_share_risk = abs(entry - stop)
    risk_amount = qty * per_share_risk
    new_notional = qty * entry
    down_reason = ""
    if adv_qty_cap is not None and qty <= adv_qty_cap and sized_down:
        down_reason = f" (sized down to {part_cap:.1f}% ADV participation cap)"
    elif sized_down:
        down_reason = f" (sized down by {config.get('max_single_stock_pct', 10)}% exposure cap)"
    check("POSITION_SIZE_NONZERO", qty > 0,
          f"qty {qty}{down_reason}"
          f" | risk ₹{risk_amount:.0f} of ₹{equity:.0f} at "
          f"{_f(config.get('max_risk_per_trade_pct', 0.5))}% configured risk")

    # --- portfolio constraints -----------------------------------------------
    exp = _exposure(account.get("positions") or [])
    sym_exp = exp["by_symbol"].get(proposal.get("symbol", "?"), 0.0)
    sector = proposal.get("sector") or "UNKNOWN"
    sec_exp = exp["by_sector"].get(sector, 0.0)
    check("MAX_SINGLE_STOCK", (sym_exp + new_notional) <= equity * _f(config.get("max_single_stock_pct", 10)) / 100.0,
          f"symbol exposure ₹{sym_exp + new_notional:.0f} vs cap "
          f"₹{equity * _f(config.get('max_single_stock_pct', 10)) / 100.0:.0f}")
    check("SECTOR_CONCENTRATION", (sec_exp + new_notional) <= equity * _f(config.get("max_sector_pct", 25)) / 100.0,
          f"sector exposure ₹{sec_exp + new_notional:.0f} vs cap "
          f"₹{equity * _f(config.get('max_sector_pct', 25)) / 100.0:.0f}")
    open_count = len((account.get("positions") or []))
    adding = 0 if any(p.get("symbol") == proposal.get("symbol") for p in (account.get("positions") or [])) else 1
    check("MAX_OPEN_POSITIONS", (open_count + adding) <= int(_f(config.get("max_open_positions", 8))),
          f"{open_count + adding} positions vs max {int(_f(config.get('max_open_positions', 8)))}")

    # --- cash ----------------------------------------------------------------
    check("CASH_AVAILABLE", new_notional <= max(_f(account.get("cash")), 0) + 1e-6,
          f"notional ₹{new_notional:.0f} vs cash ₹{_f(account.get('cash')):.0f}")

    allowed = all(c["passed"] for c in checks)
    return {
        "verdict": "ALLOWED" if allowed else "BLOCKED",
        "checks": checks,
        "halts": halts,  # auto-kill-switch triggers for the caller to persist
        "position_size": qty,
        "max_loss_estimate": round(risk_amount, 2),
        "notional": round(new_notional, 2),
        "risk_reward_ratio": rr,
        "side": side,
        "sized_down_by_cap": sized_down,
        "note": "Deterministic output. Sizing is only ever reduced by caps, never increased.",
    }


def evaluate_halt(config: dict, account: dict) -> dict:
    """Should the kill switch auto-engage right now? (deterministic)"""
    equity = max(_f(account.get("equity"), _f(config.get("capital"))), 1e-9)
    reasons = []
    if _f(account.get("today_pnl")) <= -equity * _f(config.get("daily_loss_limit_pct", 1.5)) / 100.0:
        reasons.append("DAILY_LOSS_LIMIT_BREACH")
    if _f(account.get("week_pnl")) <= -equity * _f(config.get("weekly_dd_limit_pct", 6.0)) / 100.0:
        reasons.append("WEEKLY_DRAWDOWN_BREACH")
    if int(_f(account.get("consecutive_loss_days"))) >= int(_f(config.get("consecutive_loss_days_halt", 3))):
        reasons.append("CONSECUTIVE_LOSS_DAYS_HALT")
    return {"should_halt": len(reasons) > 0, "reasons": reasons}


def capital_survival_report(config: dict, account: dict, labeled_prices: dict[str, float] | None = None) -> dict:
    """Feature-5 lite: capital preservation snapshot + stress estimates."""
    equity = max(_f(account.get("equity"), _f(config.get("capital"))), 1e-9)
    positions = account.get("positions") or []
    exp = _exposure(positions)
    utilization = exp["gross_notional"] / equity * 100.0

    # stress 1: every open position hits its stop (stops injected per position)
    stop_loss_total = 0.0
    for p in positions:
        stop = p.get("stop")
        if stop:
            d = (_f(p.get("last", p.get("avg"))) - _f(stop)) * _f(p.get("qty"))
            stop_loss_total += max(d, 0.0)

    # stress 2: volatility doubles → stop distance effectively doubles
    vol_double = stop_loss_total * 2.0

    daily_budget = equity * _f(config.get("daily_loss_limit_pct", 1.5)) / 100.0 - max(-_f(account.get("today_pnl")), 0.0)
    week_budget = equity * _f(config.get("weekly_dd_limit_pct", 6.0)) / 100.0 - max(-_f(account.get("week_pnl")), 0.0)

    return {
        "equity": round(equity, 2),
        "capital_utilization_pct": round(utilization, 2),
        "gross_exposure": round(exp["gross_notional"], 2),
        "exposure_by_sector": {k: round(v, 2) for k, v in exp["by_sector"].items()},
        "exposure_by_symbol": {k: round(v, 2) for k, v in exp["by_symbol"].items()},
        "daily_loss_budget_remaining": round(max(daily_budget, 0.0), 2),
        "weekly_dd_budget_remaining": round(max(week_budget, 0.0), 2),
        "all_stops_hit_loss": round(stop_loss_total, 2),
        "volatility_doubling_loss": round(vol_double, 2),
        "emergency_reserve_target": round(equity * 0.10, 2),
        "consecutive_loss_days": int(_f(account.get("consecutive_loss_days"))),
        "kill_switch_engaged": bool(config.get("kill_switch", False)),
        "note": ("Estimates use stated stops; gap risk can make real losses exceed stop levels. "
                 "Never use loss-recovery sizing."),
    }


# ─────────────────── portfolio risk (audit §8.2) ───────────────────

def portfolio_risk(returns: list[float] | None,
                   positions: list[dict] | None = None,
                   config: dict | None = None) -> dict:
    """Historical + parametric VaR, Expected Shortfall, exposure decomposition.

    Statistical assumptions (stated, not hidden):
      - historical VaR/ES assume the return sample is representative and
        i.i.d.-ish over the horizon — it is NOT a forecast;
      - parametric VaR assumes normal returns (underestimates tail risk);
      - all figures are percentages of current equity.

    returns: list of periodic portfolio returns (e.g. daily simple returns).
    positions: [{symbol, sector, qty, last}] for gross/net/sector exposure.
    """
    config = config or {}
    confidence = float(config.get("var_confidence", 0.95))
    out: dict = {"confidence": confidence, "assumptions": [
        "historical VaR/ES use the empirical return sample (no distributional assumption)",
        "parametric VaR assumes normal returns and UNDERESTIMATES tail risk",
        "figures describe the sampled past, not a forecast",
    ]}
    # exposure decomposition
    if positions is not None:
        gross = net = 0.0
        by_sector: dict[str, float] = {}
        for p in positions:
            notional = float(p.get("qty", 0)) * float(p.get("last", p.get("avg", 0)) or 0)
            gross += abs(notional)
            net += notional
            sec = str(p.get("sector", "UNKNOWN"))
            by_sector[sec] = by_sector.get(sec, 0.0) + abs(notional)
        out["exposure"] = {
            "gross_notional": round(gross, 2),
            "net_notional": round(net, 2),
            "gross_exposure_pct": round(gross / float(config.get("equity", gross or 1)) * 100, 2)
            if config.get("equity") else None,
            "by_sector_notional": {k: round(v, 2) for k, v in sorted(by_sector.items())},
            "n_positions": len(positions),
        }
    rets = [float(r) for r in (returns or []) if isinstance(r, (int, float)) and math.isfinite(r)]
    if len(rets) < 20:
        out["status"] = "INSUFFICIENT_HISTORY"
        out["detail"] = f"need ≥20 finite returns for VaR/ES, got {len(rets)}"
        return out
    rets_sorted = sorted(rets)
    n = len(rets_sorted)
    tail = max(1, int(math.floor((1.0 - confidence) * n)))
    var_hist = rets_sorted[tail - 1]
    tail_vals = rets_sorted[:tail]
    es = sum(tail_vals) / len(tail_vals) if tail_vals else None
    mean = sum(rets) / n
    var = sum((r - mean) ** 2 for r in rets) / max(1, n - 1)
    sd = math.sqrt(max(var, 0.0))
    # parametric VaR at the same confidence (normal z-score approximation)
    z = {-1.28: 0.10, -1.65: 0.05, -2.33: 0.01}
    zscore = -1.65 if abs(confidence - 0.95) < 0.02 else (-2.33 if abs(confidence - 0.99) < 0.02 else -1.28)
    var_param = mean + zscore * sd
    out.update({
        "status": "OK",
        "n_returns": n,
        "mean_return": round(mean, 6),
        "volatility": round(sd, 6),
        "var_historical_pct": round(abs(var_hist) * 100, 3),
        "var_parametric_pct": round(abs(var_param) * 100, 3),
        "expected_shortfall_pct": round(abs(es) * 100, 3) if es is not None else None,
        "worst_return_pct": round(rets_sorted[0] * 100, 3),
        "best_return_pct": round(rets_sorted[-1] * 100, 3),
    })
    return out


def volatility_target_weight(returns: list[float] | None, target_vol_pct: float,
                             max_leverage: float = 1.0) -> dict:
    """Volatility-targeting position weight (audit §8.2).

    weight = target_vol / realized_vol, capped at max_leverage. Returns 0 when
    volatility cannot be estimated honestly (insufficient or degenerate data).
    """
    rets = [float(r) for r in (returns or []) if isinstance(r, (int, float)) and math.isfinite(r)]
    if len(rets) < 20:
        return {"weight": 0.0, "reason": "INSUFFICIENT_HISTORY", "realized_vol_pct": None}
    mean = sum(rets) / len(rets)
    sd = math.sqrt(sum((r - mean) ** 2 for r in rets) / max(1, len(rets) - 1))
    annual_vol = sd * math.sqrt(252) * 100
    if not math.isfinite(annual_vol) or annual_vol <= 0:
        return {"weight": 0.0, "reason": "DEGENERATE_VOLATILITY", "realized_vol_pct": None}
    weight = min(float(target_vol_pct) / annual_vol, float(max_leverage))
    return {"weight": round(max(0.0, weight), 4),
            "realized_vol_pct": round(annual_vol, 3),
            "target_vol_pct": target_vol_pct, "max_leverage": max_leverage}
