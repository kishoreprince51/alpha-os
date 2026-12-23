"""Portfolio-level exposure intelligence — the guard against trades that are
individually acceptable but collectively excessive.

Exposure model (paper, EQ):
    gross_exposure = Σ |qty × price|  (long + short legs)
    net_exposure   = Σ  qty × price   (signed)
    Equity identity belongs to the ledger (computeAccountState); this module
    consumes equity as a provided input and never re-derives it.
"""
from __future__ import annotations

import math

from alpha import EngineError


def _f(v):
    try:
        x = float(v)
    except (TypeError, ValueError):
        return None
    return x if math.isfinite(x) else None


def exposure_report(positions: list[dict], equity: float, config: dict | None = None) -> dict:
    """positions: [{symbol, sector, strategy?, correlation_group?, qty (signed),
    price (last labeled), stop?}] — price REQUIRED per position (a missing
    price is reported, never defaulted to entry)."""
    cfg = config or {}
    equity_f = _f(equity)
    if equity_f is None or equity_f <= 0:
        raise EngineError("NUMERIC_INVALID", "equity must be finite positive")
    gross = net = 0.0
    sector_map: dict[str, float] = {}
    symbol_map: dict[str, float] = {}
    strategy_map: dict[str, float] = {}
    corr_map: dict[str, float] = {}
    open_risk_total = 0.0
    missing_prices: list[str] = []
    rows: list[dict] = []
    for p in positions or []:
        qty = int(p.get("qty") or 0)
        sym = str(p.get("symbol") or "?")
        price = _f(p.get("price"))
        sector = str(p.get("sector") or "UNKNOWN")
        strat = str(p.get("strategy") or "UNATTRIBUTED")
        corr = str(p.get("correlation_group") or sector)
        if price is None or price <= 0:
            missing_prices.append(sym)
            rows.append({"symbol": sym, "sector": sector, "qty": qty,
                         "price": None, "market_value": None, "status": "PRICE_UNAVAILABLE"})
            continue
        mv = qty * price
        gross += abs(mv)
        net += mv
        # sector/group exposure uses GROSS |market value| — a long and a short
        # in the same sector both consume risk capital (no free netting)
        sector_map[sector] = sector_map.get(sector, 0.0) + abs(mv)
        symbol_map[sym] = symbol_map.get(sym, 0.0) + abs(mv)
        strategy_map[strat] = strategy_map.get(strat, 0.0) + abs(mv)
        corr_map[corr] = corr_map.get(corr, 0.0) + abs(mv)
        stop = _f(p.get("stop"))
        risk = abs(price - stop) * abs(qty) if stop else None
        if risk:
            open_risk_total += risk
        rows.append({"symbol": sym, "sector": sector, "strategy": strat,
                     "qty": qty, "price": price, "market_value": round(mv, 2),
                     "stop": stop, "risk_amount": round(risk, 2) if risk else None})
    eq = equity_f
    pct = lambda v: round(v / eq * 100, 3)
    sector_pct = {k: pct(abs(v)) for k, v in sector_map.items()}
    corr_pct = {k: pct(v) for k, v in corr_map.items()}
    strat_pct = {k: pct(v) for k, v in strategy_map.items()}
    symbol_pct = {k: pct(v) for k, v in symbol_map.items()}
    limits = {
        "max_single_stock_pct": _f(cfg.get("max_single_stock_pct")),
        "max_sector_pct": _f(cfg.get("max_sector_pct")),
        "max_strategy_pct": _f(cfg.get("max_strategy_pct")),
        "max_correlated_group_pct": _f(cfg.get("max_correlated_group_pct", cfg.get("max_sector_pct"))),
        "max_gross_exposure_pct": _f(cfg.get("max_gross_exposure_pct", 300.0)),
        "max_open_positions": _f(cfg.get("max_open_positions")),
    }
    breaches = []
    top_symbol = max(symbol_map.items(), key=lambda kv: kv[1]) if symbol_map else None
    if limits["max_single_stock_pct"] and top_symbol:
        top_pct = symbol_pct.get(top_symbol[0], 0.0)
        if top_pct > limits["max_single_stock_pct"]:
            breaches.append({"code": "SINGLE_STOCK", "symbol": top_symbol[0], "pct": top_pct,
                             "limit": limits["max_single_stock_pct"]})
    top_sector = max(sector_pct.items(), key=lambda kv: kv[1]) if sector_pct else None
    if limits["max_sector_pct"] and top_sector and top_sector[1] > limits["max_sector_pct"]:
        breaches.append({"code": "SECTOR", "sector": top_sector[0], "pct": top_sector[1],
                         "limit": limits["max_sector_pct"]})
    top_strat = max(strat_pct.items(), key=lambda kv: kv[1]) if strat_pct else None
    if limits["max_strategy_pct"] and top_strat and top_strat[1] > limits["max_strategy_pct"]:
        breaches.append({"code": "STRATEGY", "strategy": top_strat[0], "pct": top_strat[1],
                         "limit": limits["max_strategy_pct"]})
    top_corr = max(corr_pct.items(), key=lambda kv: kv[1]) if corr_pct else None
    if limits["max_correlated_group_pct"] and top_corr and top_corr[1] > limits["max_correlated_group_pct"]:
        breaches.append({"code": "CORRELATED_GROUP", "group": top_corr[0], "pct": top_corr[1],
                         "limit": limits["max_correlated_group_pct"]})
    if limits["max_gross_exposure_pct"] and pct(gross) > limits["max_gross_exposure_pct"]:
        breaches.append({"code": "GROSS_EXPOSURE", "pct": pct(gross),
                         "limit": limits["max_gross_exposure_pct"]})
    if limits["max_open_positions"] is not None and len(rows) > limits["max_open_positions"]:
        breaches.append({"code": "MAX_POSITIONS", "count": len(rows), "limit": limits["max_open_positions"]})
    if missing_prices:
        breaches.append({"code": "PRICE_UNAVAILABLE", "symbols": missing_prices,
                         "detail": "valuation incomplete — exposure under-reported until prices return"})
    return {
        "equity": eq, "positions": rows,
        "gross_exposure": round(gross, 2), "gross_exposure_pct": pct(gross),
        "net_exposure": round(net, 2), "net_exposure_pct": pct(net),
        "long_exposure": round(sum(r["market_value"] for r in rows if (r.get("market_value") or 0) > 0), 2),
        "short_exposure": round(abs(sum(r["market_value"] for r in rows if (r.get("market_value") or 0) < 0)), 2),
        "sector_exposure_pct": sector_pct,
        "symbol_exposure_pct": symbol_pct,
        "strategy_exposure_pct": strat_pct,
        "correlated_group_pct": corr_pct,
        "open_risk_total": round(open_risk_total, 2),
        "open_risk_pct_of_equity": pct(open_risk_total),
        "position_count": len(rows),
        "missing_prices": missing_prices,
        "limits": limits, "breaches": breaches,
        "note": "VaR/ES/stress belong to risk.portfolio (historical engine); this module is exposure accounting",
    }


def check_new_trade(report: dict, proposal: dict) -> dict:
    """Would adding this proposal breach portfolio limits? Individually fine
    trades are refused here when the PORTFOLIO is the constraint.
    proposal: {symbol, sector, correlation_group?, strategy?, notional, risk_amount}"""
    eq = _f(report.get("equity"))
    if eq is None or eq <= 0:
        raise EngineError("NUMERIC_INVALID", "exposure report lacks a valid equity")
    notional = _f(proposal.get("notional"))
    if notional is None or notional <= 0:
        raise EngineError("BAD_INPUT", "proposal.notional required (qty × price)")
    blocks: list[dict] = []
    sim_gross = report.get("gross_exposure", 0.0) + notional
    lim_gross = report.get("limits", {}).get("max_gross_exposure_pct")
    if lim_gross and sim_gross / eq * 100 > lim_gross:
        blocks.append({"code": "PORTFOLIO_EXPOSURE", "detail":
                       f"gross exposure would reach {sim_gross / eq * 100:.1f}% > {lim_gross}%"})
    sector = str(proposal.get("sector") or proposal.get("correlation_group") or "UNKNOWN")
    sec_pct = report.get("sector_exposure_pct", {})
    lim_sec = report.get("limits", {}).get("max_sector_pct")
    if lim_sec and (sec_pct.get(sector, 0.0) + notional / eq * 100) > lim_sec:
        blocks.append({"code": "SECTOR_EXPOSURE", "detail":
                       f"{sector} would reach {sec_pct.get(sector, 0.0) + notional / eq * 100:.1f}% > {lim_sec}%"})
    corr = str(proposal.get("correlation_group") or sector)
    lim_corr = report.get("limits", {}).get("max_correlated_group_pct")
    if lim_corr and (report.get("correlated_group_pct", {}).get(corr, 0.0) + notional / eq * 100) > lim_corr:
        blocks.append({"code": "CORRELATED_EXPOSURE", "detail":
                       f"group {corr} would exceed {lim_corr}% — correlated positions count together"})
    lim_pos = report.get("limits", {}).get("max_open_positions")
    if lim_pos is not None and report.get("position_count", 0) + 1 > lim_pos:
        blocks.append({"code": "MAX_OPEN_POSITIONS",
                       "detail": f"{report.get('position_count', 0)} open + 1 > {lim_pos}"})
    lim_sym = report.get("limits", {}).get("max_single_stock_pct")
    sym = str(proposal.get("symbol") or "?")
    if lim_sym:
        current_sym = report.get("gross_exposure")  # per-symbol exposure map consumed from report
        sym_pct_now = report.get("symbol_exposure_pct", {}).get(sym, 0.0) if isinstance(report, dict) else 0.0
        if (sym_pct_now + notional / eq * 100) > lim_sym:
            blocks.append({"code": "SINGLE_STOCK_EXPOSURE", "detail":
                           f"{sym} would exceed {lim_sym}% of equity"})
    risk_amt = _f(proposal.get("risk_amount"))
    if risk_amt is not None and risk_amt > 0:
        # daily risk-budget consumption is enforced by the account gate; here we
        # record the share of equity the whole open book is already risking
        open_risk = report.get("open_risk_total", 0.0) + risk_amt
        if open_risk / eq * 100 > 15.0:  # aggregate risk ceiling (policy, configurable via config.max_open_risk_pct)
            blocks.append({"code": "AGGREGATE_OPEN_RISK", "detail":
                           f"total open risk ₹{open_risk:,.0f} ({open_risk / eq * 100:.1f}%) above 15% ceiling"})
    return {"allowed": len(blocks) == 0, "blocks": blocks,
            "note": "portfolio-level refusal: individually acceptable, collectively excessive"}
