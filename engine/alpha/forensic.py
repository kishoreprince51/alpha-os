"""Post-trade forensics (Feature 8 lite): structured investigation of a closed trade."""
from __future__ import annotations


def report(trade: dict, recommendation: dict | None, fills: list[dict] | None = None) -> dict:
    """trade: PaperTrade-like dict; recommendation: rec payload (may be None)."""
    entry = float(trade.get("entryPrice", 0))
    exit_price = float(trade.get("exitPrice", 0))
    expected_entry = None
    expected_target = None
    expected_stop = None
    if recommendation:
        zone = recommendation.get("entry_zone") or []
        expected_entry = zone[0] if zone else recommendation.get("market_price")
        expected_target = recommendation.get("target_1")
        expected_stop = recommendation.get("stop_loss")
    entry_slip = round(entry - expected_entry, 2) if (expected_entry and entry) else None
    thesis_valid = None
    reasons = []
    if recommendation:
        rec_dir = recommendation.get("recommendation")
        won = (trade.get("pnl", 0) or 0) > 0
        if rec_dir in ("BUY", "SELL"):
            thesis_valid = ("THESIS_CONFIRMED" if won else "THESIS_FAILED")
            reasons.append(f"Original recommendation {rec_dir}; trade closed {'profitable' if won else 'at a loss'}.")
    exit_reason = trade.get("exitReason")
    if exit_reason == "STOP":
        reasons.append("Stop-loss executed as planned — capital preserved per risk design.")
    elif exit_reason == "TARGET":
        reasons.append("Target reached before stop — reward leg realized.")
    elif exit_reason == "MANUAL":
        reasons.append("Manual exit — review whether exit was thesis-driven or emotional (revenge check).")
    charges = float(trade.get("charges", 0) or 0)
    gross = float(trade.get("pnl", 0) or 0) + charges
    cost_drag = round((charges / max(abs(gross), 1e-9)) * 100, 2) if gross else None
    contributions = (recommendation or {}).get("agents_participated") or []
    suggestions = []
    if entry_slip is not None and abs(entry_slip) > 0:
        suggestions.append("Entry deviated from the approved zone — improve execution timing or use limit orders in the entry zone.")
    if cost_drag and cost_drag > 15:
        suggestions.append("Charges consumed a large share of gross P&L — consider wider targets or fewer, higher-quality trades.")
    if exit_reason == "MANUAL":
        suggestions.append("Manual exits dominate failure modes — enforce thesis-based exit rules.")
    suggestions.append("Record which evidence held up; feed lessons into the next committee run (reflection memory).")
    return {
        "trade_id": trade.get("id"),
        "expected_vs_actual": {
            "expected_entry": expected_entry, "actual_entry": entry, "entry_deviation": entry_slip,
            "expected_target": expected_target, "expected_stop": expected_stop,
            "actual_exit": exit_price, "exit_reason": exit_reason,
        },
        "cost_analysis": {"gross_pnl": round(gross, 2), "charges": round(charges, 2),
                          "slippage_rs": trade.get("slippageRs", 0), "cost_drag_pct": cost_drag},
        "thesis_check": thesis_valid,
        "agent_contributions": contributions,
        "findings": reasons,
        "improvement_suggestions": suggestions,
        "note": ("Forensic reports are retrospective analysis. Proposed improvements must pass "
                 "independent backtesting and explicit operator approval before any strategy change."),
    }
