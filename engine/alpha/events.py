"""Event intelligence (Feature 6 lite): event proximity, gap-risk flags, trade windows."""
from __future__ import annotations

from datetime import datetime


def _parse(ts: str) -> datetime:
    return datetime.fromisoformat(ts)


def event_proximity(events: list[dict], now_iso: str, sector: str | None = None,
                    horizon_days: float = 7.0) -> dict:
    """Nearest relevant upcoming events affecting the sector, with block flags."""
    now = _parse(now_iso)
    relevant = []
    for e in events or []:
        try:
            when = _parse(e["eventDate"])
        except (KeyError, ValueError):
            continue
        hours = (when - now).total_seconds() / 3600.0
        if hours < -24 or hours > horizon_days * 24:
            continue
        affected = e.get("affectedSectors") or []
        hits = ("ALL" in affected or (sector or "").upper() in [a.upper() for a in affected]
                or e.get("category") == "EXPIRY")
        if not hits:
            continue
        relevant.append({
            "title": e.get("title"),
            "category": e.get("category"),
            "impact": e.get("impact"),
            "event_date": e.get("eventDate"),
            "hours_away": round(hours, 1),
            "gap_risk_note": e.get("gapRiskNote"),
            "high_impact": (e.get("impact") or "").upper() == "HIGH",
        })
    relevant.sort(key=lambda x: x["hours_away"])
    upcoming_high = [r for r in relevant if r["high_impact"] and r["hours_away"] >= 0]
    nearest_hours = upcoming_high[0]["hours_away"] if upcoming_high else None
    return {
        "events": relevant[:10],
        "nearest_high_impact_hours": nearest_hours,
        "gap_risk_flag": nearest_hours is not None and nearest_hours <= 48,
        "note": ("Event impact can never be predicted with certainty; the calendar "
                 "is a risk-awareness tool, not a forecast."),
    }
