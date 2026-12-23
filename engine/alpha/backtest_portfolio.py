"""Multi-symbol portfolio backtester with shared capital and honest constraints.

Extends the single-symbol simulator (alpha.backtest) to a portfolio:

  - multiple simultaneous symbols sharing ONE cash pool;
  - cash is never allowed to go negative (entries are sized to available cash);
  - position limits: max_positions and per-position notional cap (max_weight_pct);
  - sector concentration cap via an optional sector map;
  - strategy-level capital allocation: each symbol runs its own strategy/params;
  - liquidity constraints per symbol (bar-volume or ADV participation);
  - point-in-time universe membership: signals are only honoured inside each
    symbol's membership window; a position is force-closed when its window ends
    (DELISTED / SUSPENDED) — no survivorship-bias free rides;
  - portfolio-level drawdown halt (optional) that liquidates and blocks entries;
  - signal-driven exits plus an optional periodic equal-weight rebalance.

Execution assumptions match the single-symbol engine: signals on close t fill at
open t+1, entry-day barrier evaluation, conservative intrabar ambiguity,
date-aware statutory charges, and explicit fidelity reporting. Input bars MUST
be corporate-action adjusted and point-in-time correct — this simulator does
not synthesize adjustments or rewrite history.
"""
from __future__ import annotations

import math
from typing import Any

from alpha import paper
from alpha.backtest import (SIGNAL_FN, STRATEGIES, _exit_rules, _liq_cap,
                            _metrics)

ANNUALISATION_DAYS = 252


def _bar_date(b: dict) -> str:
    return str(b["ts"])[:10]


def run_portfolio(bars_by_symbol: dict[str, list[dict]],
                  strategies: dict[str, dict] | str,
                  config: dict | None = None) -> dict:
    """Run a shared-capital portfolio backtest.

    bars_by_symbol: {symbol: [{ts, o, h, l, c, v}] oldest→newest, daily bars}.
    strategies: {symbol: {"strategy": name, "params": {...}}} or a single
                strategy name applied to every symbol.
    config: capital, risk_pct_per_trade, spread_bps, product, max_deploy_pct,
            max_positions, max_weight_pct, sector_map, sector_cap_pct,
            membership, liquidity, portfolio_stop_pct, rebalance_every_bars,
            seed, fidelity, data_source, data_license.
    """
    cfg = {
        "capital": 1_000_000.0, "risk_pct_per_trade": 0.5, "spread_bps": 6.0,
        "product": "INTRADAY", "max_deploy_pct": 95.0, "max_positions": 10,
        "max_weight_pct": 30.0, "sector_cap_pct": 40.0, "seed": 7,
        "fidelity": "DAILY_OHLC",
    }
    cfg.update(config or {})
    fidelity = str(cfg.get("fidelity", "DAILY_OHLC")).upper()
    if fidelity not in ("DAILY_OHLC", "INTRADAY_BAR"):
        raise ValueError(f"FIDELITY_NOT_IMPLEMENTED: {fidelity}")
    spread = float(cfg["spread_bps"])
    risk_pct = float(cfg["risk_pct_per_trade"]) / 100.0
    seed = int(cfg["seed"])
    product = cfg["product"]
    segment = cfg.get("segment", "EQ")
    liq = cfg.get("liquidity") or {}
    sector_map = cfg.get("sector_map") or {}
    sector_cap = float(cfg.get("sector_cap_pct", 100.0)) / 100.0
    membership = cfg.get("membership") or {}
    max_positions = int(cfg["max_positions"])
    max_weight = float(cfg["max_weight_pct"]) / 100.0
    portfolio_stop_pct = float(cfg.get("portfolio_stop_pct", 0) or 0.0)
    rebalance_every = int(cfg.get("rebalance_every_bars", 0) or 0)

    # resolve per-symbol strategy/params
    resolved: dict[str, tuple[str, dict]] = {}
    for sym in bars_by_symbol:
        if isinstance(strategies, dict):
            spec = strategies.get(sym, {})
        elif isinstance(strategies, str):
            # a single strategy name applied to every symbol (D1: this form
            # previously fell back to SMA_CROSS — now honoured)
            spec = {"strategy": strategies}
        else:
            spec = {}
        if isinstance(spec, str):
            spec = {"strategy": spec}
        name = spec.get("strategy", "SMA_CROSS")
        if name not in SIGNAL_FN:
            raise ValueError(f"unknown strategy {name} for {sym}")
        params = dict(STRATEGIES[name])
        params.update(spec.get("params") or {})
        params["strategy"] = name
        resolved[sym] = (name, params)

    # build the merged trading calendar and per-symbol bar lookup
    dates = sorted({_bar_date(b) for bars in bars_by_symbol.values() for b in bars})
    by_date: dict[str, dict[str, dict]] = {d: {} for d in dates}
    bar_index: dict[tuple[str, str], int] = {}
    for sym, bars in bars_by_symbol.items():
        for k, b in enumerate(bars):
            d = _bar_date(b)
            by_date[d][sym] = b
            bar_index[(sym, d)] = k

    def in_membership(sym: str, d: str) -> bool:
        windows = membership.get(sym)
        if not windows:
            return True
        return any(str(w[0]) <= d <= str(w[1]) for w in windows)

    def membership_active_today(sym: str, d: str) -> bool:
        windows = membership.get(sym)
        if not windows:
            return True
        return any(str(w[0]) <= d <= str(w[1]) for w in windows)

    def membership_ended(sym: str, d: str) -> bool:
        windows = membership.get(sym)
        if not windows:
            return False
        return all(d > str(w[1]) for w in windows)

    cash = float(cfg["capital"])
    start_equity = cash
    positions: dict[str, dict] = {}
    trades: list[dict] = []
    curve: list[dict] = []
    entries_rejected = 0
    peak_equity = start_equity
    halted = False
    rebalances = 0

    def portfolio_equity(prices: dict[str, float]) -> float:
        """ONE AUTHORITATIVE ACCOUNTING IDENTITY (no-leverage cash equity):

            Equity = Cash + Σ_long qty×last  −  Σ_short qty×last

        The cash ledger already debited long entry notional and credited short
        proceeds, so adding the CURRENT market value of holdings and
        subtracting the CURRENT short liability yields true equity. Symbols
        without a price today are valued at their last known close (never
        silently dropped — a missing price is a data problem, not a zero).
        """
        eq = cash
        for sym, p in positions.items():
            px = prices.get(sym)
            if px is None:
                px = p.get("last_close", p["entry"])
            eq += p["qty"] * px if p["side"] == "LONG" else -p["qty"] * px
        return eq

    def close_position(sym: str, bar: dict, price: float, reason: str,
                       exact: bool = False) -> bool:
        nonlocal cash
        pos = positions.get(sym)
        if not pos:
            return True
        qty = pos["qty"]
        fill_qty = qty
        cap = _liq_cap([bar], 0, liq)
        if cap is not None and cap < qty:
            fill_qty = max(0, cap)
        if fill_qty <= 0:
            pos["exit_pending"] = {"reason": reason, "placed": _bar_date(bar)}
            return False
        side = "SELL" if pos["side"] == "LONG" else "BUY"
        if exact:
            px = float(price)
        else:
            f = paper.simulate_fill(side, fill_qty, "MARKET", None, price, spread, seed + len(trades))
            px = float(f["fill_price"])
        ch = paper.charges(side, fill_qty, px, product, segment, _bar_date(bar))
        direction = 1 if pos["side"] == "LONG" else -1
        gross = (px - pos["entry"]) * fill_qty * direction
        entry_alloc = pos["entry_charges"] * (fill_qty / pos["orig_qty"])
        # cash ledger: a long exit receives proceeds, a short exit pays them back
        if pos["side"] == "LONG":
            cash += px * fill_qty - ch["total"]
        else:
            cash -= px * fill_qty + ch["total"]
        trades.append({
            "symbol": sym, "side": pos["side"], "qty": fill_qty,
            "entry_price": pos["entry"], "exit_price": px,
            "entry_ts": pos["entry_ts"], "exit_ts": bar["ts"],
            "exit_reason": reason, "partial": fill_qty < qty,
            "remaining_qty": qty - fill_qty if fill_qty < qty else 0,
            "gross_pnl": round(gross, 2),
            "charges": round(entry_alloc + ch["total"], 2),
            "net_pnl": round(gross - ch["total"] - entry_alloc, 2),
        })
        if fill_qty < qty:
            pos["qty"] -= fill_qty
            pos["exit_pending"] = {"reason": reason + "_PARTIAL_CARRY", "placed": _bar_date(bar)}
            return False
        del positions[sym]
        return True

    def sector_exposure(sym: str, notional: float) -> float:
        """Gross notional in the symbol's sector after a hypothetical entry."""
        sector = sector_map.get(sym)
        if not sector:
            return 0.0
        total = notional
        for s2, p2 in positions.items():
            if sector_map.get(s2) == sector:
                total += p2["qty"] * p2["entry"]
        return total

    for d in dates:
        todays = by_date[d]
        # ── 1. manage open positions ──
        for sym, bar in todays.items():
            pos = positions.get(sym)
            if not pos:
                continue
            o, h, l, c = float(bar["o"]), float(bar["h"]), float(bar["l"]), float(bar["c"])
            long = pos["side"] == "LONG"
            stop, target = pos["stop"], pos["target"]
            if membership_ended(sym, d):
                close_position(sym, bar, c, "DELISTED")
                continue
            if pos.get("exit_pending"):
                close_position(sym, bar, o, pos["exit_pending"]["reason"])
                if sym in positions:
                    continue
            if sym not in positions:
                continue
            if stop > 0 and ((long and o <= stop) or (not long and o >= stop)):
                close_position(sym, bar, o, "STOP_GAP")
            elif target > 0 and ((long and o >= target) or (not long and o <= target)):
                close_position(sym, bar, o, "TARGET_GAP")
            elif stop > 0 and ((long and l <= stop) or (not long and h >= stop)):
                close_position(sym, bar, stop, "STOP")
            elif target > 0 and ((long and h >= target) or (not long and l <= target)):
                close_position(sym, bar, target, "TARGET")
            else:
                # rule exits are evaluated on the symbol's own series at its own index
                series = bars_by_symbol[sym]
                idx = bar_index.get((sym, d), 0)
                if _exit_rules(series, idx, pos, resolved[sym][1]) == 0:
                    pos["exit_pending"] = {"reason": "RULE_EXIT", "placed": d}

        # ── 2. entries from the PRIOR bar's close signal ──
        if not halted:
            # equity for sizing uses the authoritative identity (close prices
            # known for this bar; other positions valued at last known close)
            equity_now = portfolio_equity({s: float(b["c"]) for s, b in todays.items()})
            for sym, bar in todays.items():
                if sym in positions or len(positions) >= max_positions:
                    continue
                if not in_membership(sym, d):
                    continue
                series = bars_by_symbol[sym]
                idx = bar_index.get((sym, d), 0)
                if idx < 1:
                    continue
                # signal computed on the symbol's previous closed bar
                sig = SIGNAL_FN[resolved[sym][0]](series, idx - 1, resolved[sym][1])
                if sig == 0:
                    continue
                name, params = resolved[sym]
                side = "LONG" if sig > 0 else "SHORT"
                o = float(bar["o"])
                f = paper.simulate_fill("BUY" if side == "LONG" else "SELL", 1, "MARKET",
                                        None, o, spread, seed + len(trades))
                entry = float(f["fill_price"])
                stop_pct = float(params.get("stop_pct", 3.0)) or 0.0
                target_pct = float(params.get("target_pct", 0.0)) or 0.0
                stop = entry * (1 - stop_pct / 100.0) if side == "LONG" else (entry * (1 + stop_pct / 100.0) if stop_pct else 0)
                target = 0.0
                if target_pct:
                    target = entry * (1 + target_pct / 100.0) if side == "LONG" else entry * (1 - target_pct / 100.0)
                per_share_risk = abs(entry - stop) if stop > 0 else max(entry * 0.01, 0.5)
                qty = int((equity_now * risk_pct) / per_share_risk) if per_share_risk > 0 else 0
                qty = min(qty, int(equity_now * max_weight / entry),
                          int(cash * float(cfg["max_deploy_pct"]) / 100.0 / entry))
                cap = _liq_cap([bar], 0, liq)
                if cap is not None and cap < qty:
                    qty = max(0, cap)
                notional = qty * entry
                if qty >= 1 and sector_map.get(sym) and \
                        sector_exposure(sym, notional) > equity_now * sector_cap:
                    entries_rejected += 1
                    continue
                if qty >= 1 and notional <= cash:
                    ch = paper.charges("BUY" if side == "LONG" else "SELL", qty, entry,
                                       product, segment, d)
                    # cash ledger: a long entry pays notional, a short entry receives it
                    if side == "LONG":
                        cash -= notional + ch["total"]
                    else:
                        cash += notional - ch["total"]
                    positions[sym] = {
                        "side": side, "qty": qty, "orig_qty": qty, "entry": entry,
                        "entry_ts": bar["ts"], "stop": round(stop, 2),
                        "target": round(target, 2), "entry_charges": ch["total"],
                        "exit_pending": None,
                    }
                    # entry-day barrier evaluation
                    long = side == "LONG"
                    l, h = float(bar["l"]), float(bar["h"])
                    if stop > 0 and ((long and l <= stop) or (not long and h >= stop)):
                        close_position(sym, bar, stop, "STOP")
                    elif target > 0 and ((long and h >= target) or (not long and l <= target)):
                        close_position(sym, bar, target, "TARGET")
                elif sig != 0:
                    entries_rejected += 1

        # ── 3. periodic equal-weight rebalance (optional) ──
        if rebalance_every and len(curve) and len(curve) % rebalance_every == 0 and positions:
            # target weight uses TRUE equity (authoritative identity), never a
            # cash-only or entry-notional approximation
            equity_at_rebalance = portfolio_equity({s: float(b["c"]) for s, b in todays.items()})
            target_notional = equity_at_rebalance / max_positions
            for sym in list(positions):
                pos = positions[sym]
                bar = todays.get(sym)
                if not bar:
                    continue
                new_qty = int(target_notional / pos["entry"])
                if new_qty < pos["qty"]:
                    if new_qty == 0:
                        close_position(sym, bar, float(bar["c"]), "REBALANCE_TRIM", exact=True)
                    else:
                        # partial trim: market fill through the cash ledger with a
                        # full trade record (every fill is auditable)
                        excess = pos["qty"] - new_qty
                        side = "SELL" if pos["side"] == "LONG" else "BUY"
                        f = paper.simulate_fill(side, excess, "MARKET", None,
                                                float(bar["c"]), spread, seed + len(trades))
                        px = float(f["fill_price"])
                        ch = paper.charges(side, excess, px, product, segment, d)
                        if pos["side"] == "LONG":
                            cash += px * excess - ch["total"]
                        else:
                            cash -= px * excess + ch["total"]
                        direction = 1 if pos["side"] == "LONG" else -1
                        gross_trim = (px - pos["entry"]) * excess * direction
                        entry_alloc = pos["entry_charges"] * (excess / pos["orig_qty"])
                        trades.append({
                            "symbol": sym, "side": pos["side"], "qty": excess,
                            "entry_price": pos["entry"], "exit_price": px,
                            "entry_ts": pos["entry_ts"], "exit_ts": bar["ts"],
                            "exit_reason": "REBALANCE_TRIM", "partial": True,
                            "remaining_qty": new_qty,
                            "gross_pnl": round(gross_trim, 2),
                            "charges": round(entry_alloc + ch["total"], 2),
                            "net_pnl": round(gross_trim - entry_alloc - ch["total"], 2),
                        })
                        pos["qty"] = new_qty
            rebalances += 1

        # ── 4. mark-to-market + portfolio-level stop ──
        # Authoritative identity: Equity = Cash + Σ_long qty×last − Σ_short qty×last
        mtm = portfolio_equity({s: float(b["c"]) for s, b in todays.items()})
        for sym, pos in positions.items():
            bar = todays.get(sym)
            if bar:
                pos["last_close"] = float(bar["c"])
        curve.append({"ts": d, "equity": round(mtm, 2)})
        peak_equity = max(peak_equity, mtm)
        if portfolio_stop_pct and not halted and peak_equity > 0 and \
                (peak_equity - mtm) / peak_equity * 100 >= portfolio_stop_pct:
            halted = True
            for sym in list(positions):
                bar = todays.get(sym)
                if bar:
                    close_position(sym, bar, float(bar["c"]), "PORTFOLIO_STOP")

    # ── 5. end-of-period liquidation ──
    for sym in list(positions):
        bars = bars_by_symbol[sym]
        if bars:
            close_position(sym, bars[-1], float(bars[-1]["c"]), "END_OF_TEST")
    if curve:
        curve[-1]["equity"] = round(cash, 2)

    metrics = _metrics(trades, curve, start_equity)
    gross_exposure_peak = 0.0
    for sym in bars_by_symbol:
        for t in [x for x in trades if x["symbol"] == sym]:
            gross_exposure_peak = max(gross_exposure_peak, t["qty"] * t["entry_price"])
    turnover = sum(t["qty"] * t["entry_price"] for t in trades) / start_equity if start_equity else 0.0
    return {
        "symbols": sorted(bars_by_symbol),
        "config": cfg,
        "bars_used": len(dates),
        "from_ts": dates[0] if dates else None,
        "to_ts": dates[-1] if dates else None,
        "trades": trades,
        "equity_curve": curve,
        "monthly_returns_pct": metrics["monthly_returns_pct"],
        "final_equity": round(cash, 2),
        "net_return_pct": metrics["net_return_pct"],
        "max_drawdown_pct": metrics["max_drawdown_pct"],
        "sharpe": metrics["sharpe"],
        "n_trades": len(trades),
        "win_rate_pct": metrics["win_rate_pct"],
        "profit_factor": metrics["profit_factor"],
        "entries_rejected": entries_rejected,
        "rebalances": rebalances,
        "halted_by_portfolio_stop": halted,
        "turnover_pct": round(turnover * 100, 2),
        "peak_single_position_notional": round(gross_exposure_peak, 2),
        "execution": {
            "fidelity": fidelity,
            "data_resolution": str(cfg.get("data_resolution", "1d")),
            "execution_policy": "NEXT_OPEN",
            "slippage_model": "half-spread + 2-5bps impact + seeded jitter",
            "commission_model": "date-aware statutory schedule (paper.charges)",
            "intrabar_ambiguity_policy": "CONSERVATIVE_STOP_FIRST",
            "universe": "point-in-time membership windows" if membership else "all provided symbols (no membership filter)",
            "corporate_actions": "input bars must be corporate-action adjusted; the simulator does not synthesize adjustments",
            "data_source": str(cfg.get("data_source", "unspecified")),
            "data_license": str(cfg.get("data_license", "unspecified")),
        },
        "note": ("SIMULATED portfolio history — shared capital, cash never negative, "
                 "point-in-time membership, date-aware statutory charges. Past performance "
                 "does NOT guarantee future results."),
        "simulated": True,
    }
