"""Indian market conventions for Alpha OS (NSE / BSE).

Extensible exchange registry. Exchanges run in Asia/Kolkata. Statutory charges
are NOT reimplemented here — they reuse `engine.alpha.paper.charges` (the
date-aware, golden-tested schedule). Lot sizes, tick sizes, expiries and
holidays come from the instrument master / exchange calendar; the helpers here
validate them and compute configurable estimates, never authoritative values.
"""
from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from typing import Any

try:
    from zoneinfo import ZoneInfo
    IST = ZoneInfo("Asia/Kolkata")
except Exception:  # pragma: no cover
    IST = timezone(timedelta(hours=5, minutes=30))

EXCHANGES = ("NSE", "BSE")
SESSIONS = {
    "NSE": {"pre_open": "09:00", "open": "09:15", "close": "15:30", "timezone": "Asia/Kolkata"},
    "BSE": {"pre_open": "09:00", "open": "09:15", "close": "15:30", "timezone": "Asia/Kolkata"},
}

# Configurable default expiry weekdays (Monday=0 ... Sunday=6). NSE/BSE expiry
# days have changed by exchange circular; treat this as a configurable default,
# not an authoritative calendar — re-validate against the current circular.
DEFAULT_EXPIRY_WEEKDAY = {"NSE": 1, "BSE": 1}  # Tuesday

# Configurable margin estimates (percent of notional). ESTIMATE ONLY — a broker
# or exchange SPAN file is authoritative. Values kept conservative and explicit.
MARGIN_ESTIMATE_PCT = {
    ("EQ", "INTRADAY"): 20.0,
    ("EQ", "DELIVERY"): 100.0,
    ("FUT", "INTRADAY"): 15.0,
    ("OPT", "BUY"): 100.0,   # premium paid
    ("OPT", "SELL"): 20.0,   # exposure + SPAN estimate
}


def to_ist(dt: datetime | None = None) -> datetime:
    dt = dt or datetime.now(timezone.utc)
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc).astimezone(IST)
    return dt.astimezone(IST)


def is_trading_day(d: date, holidays: set[date] | tuple[date, ...] = ()) -> bool:
    return d.weekday() < 5 and d not in set(holidays)


def session_phase(now: datetime | None = None, exchange: str = "NSE") -> str:
    if exchange.upper() not in SESSIONS:
        raise ValueError(f"unsupported exchange {exchange}")
    ist = to_ist(now)
    if not is_trading_day(ist.date()):
        return "CLOSED"
    hhmm = ist.hour * 60 + ist.minute
    s = SESSIONS[exchange.upper()]
    pre = tuple(int(x) for x in s["pre_open"].split(":"))
    opn = tuple(int(x) for x in s["open"].split(":"))
    cls = tuple(int(x) for x in s["close"].split(":"))
    pre_m, opn_m, cls_m = pre[0] * 60 + pre[1], opn[0] * 60 + opn[1], cls[0] * 60 + cls[1]
    if hhmm < pre_m:
        return "CLOSED"
    if hhmm < opn_m:
        return "PRE_OPEN"
    if hhmm <= cls_m:
        return "OPEN"
    return "CLOSED"


def normalize_symbol(symbol: str, exchange: str = "NSE") -> dict:
    ex = exchange.upper()
    if ex not in EXCHANGES:
        raise ValueError(f"unsupported exchange {ex}")
    sym = str(symbol or "").strip().upper()
    if not sym:
        raise ValueError("symbol required")
    return {
        "exchange": ex,
        "symbol": sym,
        "trading_symbol": sym,
        "instrument_key": f"{ex}:{sym}",
        "timezone": "Asia/Kolkata",
    }


def validate_contract(spec: dict) -> list[str]:
    """Validate an equity/derivative contract description.
    spec: {exchange, symbol, asset_class, lot_size?, tick_size?, expiry?, strike?, option_type?}"""
    problems: list[str] = []
    ex = str(spec.get("exchange") or "").upper()
    if ex not in EXCHANGES:
        problems.append(f"unknown_exchange:{ex or 'missing'}")
    if not str(spec.get("symbol") or "").strip():
        problems.append("missing_symbol")
    asset = str(spec.get("asset_class") or "EQUITY").upper()
    if asset in ("FUTURES", "OPTIONS"):
        ls = spec.get("lot_size")
        if not isinstance(ls, int) or ls <= 0:
            problems.append("invalid_lot_size")
        ts = spec.get("tick_size")
        if ts is None or float(ts) <= 0:
            problems.append("invalid_tick_size")
        if not spec.get("expiry"):
            problems.append("missing_expiry")
    if asset == "OPTIONS":
        if spec.get("strike") is None or float(spec.get("strike") or 0) <= 0:
            problems.append("invalid_strike")
        if str(spec.get("option_type") or "").upper() not in ("CE", "PE"):
            problems.append("invalid_option_type")
    return problems


def expiry_dates(reference: date, *, exchange: str = "NSE", weekly: bool = True,
                 count: int = 4, holidays: set[date] | tuple[date, ...] = (),
                 weekday: int | None = None) -> list[date]:
    """Next expiry dates. Weekly: next `weekday`; monthly: last `weekday` of month.
    Holiday shifts are NOT inferred — dates landing on a holiday are skipped
    (actual exchange shift must be confirmed from the official calendar)."""
    ex = exchange.upper()
    if ex not in EXCHANGES:
        raise ValueError(f"unsupported exchange {ex}")
    wd = DEFAULT_EXPIRY_WEEKDAY[ex] if weekday is None else int(weekday)
    hol = set(holidays)
    out: list[date] = []
    if weekly:
        d = reference
        delta = (wd - d.weekday()) % 7
        d = d + timedelta(days=delta)
        while len(out) < count:
            if is_trading_day(d, hol):
                out.append(d)
            d += timedelta(days=7)
        return out
    y, m = reference.year, reference.month
    while len(out) < count:
        # last wd of month m
        nxt = date(y + (1 if m == 12 else 0), 1 if m == 12 else m + 1, 1)
        last = nxt - timedelta(days=1)
        while last.weekday() != wd:
            last -= timedelta(days=1)
        if last >= reference and is_trading_day(last, hol):
            out.append(last)
        m += 1
        if m > 12:
            m = 1
            y += 1
    return out


def estimate_charges(side: str, qty: int, price: float, *, product: str = "INTRADAY",
                     segment: str = "EQ", trade_date: str | None = None) -> dict:
    """Reuse the golden-tested statutory charge engine (no duplicate cost model)."""
    from . import paper
    return paper.charges(side, qty, price, product=product, segment=segment, trade_date=trade_date)


def margin_estimate(notional: float, *, segment: str = "EQ", product: str = "INTRADAY",
                    overrides: dict | None = None) -> dict:
    """Deterministic margin ESTIMATE (not a broker/exchange figure)."""
    seg = (segment or "EQ").upper()
    prod = (product or "INTRADAY").upper()
    pct = (overrides or {}).get((seg, prod), MARGIN_ESTIMATE_PCT.get((seg, prod)))
    if pct is None:
        return {"status": "UNKNOWN_COMBINATION", "segment": seg, "product": prod,
                "note": "ESTIMATE ONLY — confirm with broker SPAN/exposure margins"}
    n = float(notional)
    return {
        "status": "OK", "segment": seg, "product": prod,
        "margin_pct": pct, "notional": round(n, 2),
        "margin_estimate": round(n * pct / 100.0, 2),
        "label": "ESTIMATE",
        "note": "Configurable approximation. Not an exchange/broker margin value.",
    }
