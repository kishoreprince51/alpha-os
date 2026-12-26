"""Synthetic market data generator (MOCK provider).

Generates deterministic (seeded), realistic-looking NSE-like data:
  * daily OHLCV for indices + stocks over N days with regime-switching GBM
    (market factor + sector beta + idiosyncratic noise),
  * 5-minute intraday bars for the last few sessions (brownian bridge + U-shaped volume),
  * India VIX series coupled to realized market vol,
  * templated news items with sentiment/reliability and honest mock source labels,
  * an economic-event calendar (generic, labeled MOCK),
  * options chains with IV smile and Black-Scholes-consistent premiums.

Every artifact this module produces is SIMULATED and must be displayed with a
MOCK DATA badge. Seeds derive from zlib.crc32 (stable across processes).
"""
from __future__ import annotations

import math
import random
import zlib
from datetime import datetime, timedelta, timezone

IST = timezone(timedelta(hours=5, minutes=30))

SECTORS = ["IT", "BANK", "ENERGY", "AUTO", "PHARMA", "FMCG", "METALS", "FINANCIALS", "TELECOM", "INFRA"]

# symbol, name, sector, approx price, beta, fno
UNIVERSE = [
    ("RELIANCE", "Reliance Industries", "ENERGY", 1280, 1.05, True),
    ("TCS", "Tata Consultancy Services", "IT", 3890, 0.75, True),
    ("INFY", "Infosys", "IT", 1620, 0.85, True),
    ("HDFCBANK", "HDFC Bank", "BANK", 1690, 1.0, True),
    ("ICICIBANK", "ICICI Bank", "BANK", 1270, 1.05, True),
    ("SBIN", "State Bank of India", "BANK", 810, 1.2, True),
    ("AXISBANK", "Axis Bank", "BANK", 1150, 1.15, True),
    ("KOTAKBANK", "Kotak Mahindra Bank", "BANK", 1760, 0.95, True),
    ("ITC", "ITC Ltd", "FMCG", 415, 0.55, True),
    ("HINDUNILVR", "Hindustan Unilever", "FMCG", 2380, 0.5, True),
    ("LT", "Larsen & Toubro", "INFRA", 3560, 1.1, True),
    ("MARUTI", "Maruti Suzuki", "AUTO", 12200, 1.0, True),
    ("TATAMOTORS", "Tata Motors", "AUTO", 690, 1.35, True),
    ("M&M", "Mahindra & Mahindra", "AUTO", 2950, 1.15, True),
    ("SUNPHARMA", "Sun Pharmaceutical", "PHARMA", 1780, 0.7, True),
    ("CIPLA", "Cipla", "PHARMA", 1480, 0.75, False),
    ("TATASTEEL", "Tata Steel", "METALS", 145, 1.4, True),
    ("JSWSTEEL", "JSW Steel", "METALS", 1020, 1.35, True),
    ("HINDALCO", "Hindalco Industries", "METALS", 640, 1.45, False),
    ("BHARTIARTL", "Bharti Airtel", "TELECOM", 1620, 0.85, True),
    ("WIPRO", "Wipro", "IT", 290, 0.8, False),
    ("BAJFINANCE", "Bajaj Finance", "FINANCIALS", 7100, 1.25, True),
    ("ASIANPAINT", "Asian Paints", "FMCG", 2450, 0.8, False),
    ("DMART", "Avenue Supermarts", "FMCG", 3650, 0.85, False),
    ("NTPC", "NTPC Ltd", "ENERGY", 340, 0.9, False),
    ("ONGC", "Oil & Natural Gas Corp", "ENERGY", 240, 1.15, False),
    ("ADANIENT", "Adani Enterprises", "INFRA", 2380, 1.6, True),
    ("DLF", "DLF Ltd", "INFRA", 780, 1.3, False),
    ("PERSISTENT", "Persistent Systems", "IT", 5600, 1.05, False),
    ("DIVISLAB", "Divi's Laboratories", "PHARMA", 5900, 0.8, False),
    ("TITAN", "Titan Company", "FMCG", 3350, 0.9, True),
    ("ULTRACEMCO", "UltraTech Cement", "INFRA", 11500, 1.0, True),
    ("POWERGRID", "Power Grid Corp", "ENERGY", 280, 0.75, False),
    ("HCLTECH", "HCL Technologies", "IT", 1830, 0.8, True),
    ("TECHM", "Tech Mahindra", "IT", 1650, 0.9, False),
    ("INDUSINDBK", "IndusInd Bank", "BANK", 980, 1.25, True),
    ("PNB", "Punjab National Bank", "BANK", 105, 1.3, False),
    ("CANBK", "Canara Bank", "BANK", 105, 1.25, False),
    ("SUZLON", "Suzlon Energy", "ENERGY", 50, 1.5, False),
    ("BPCL", "Bharat Petroleum", "ENERGY", 310, 1.1, False),
    ("HEROMOTOCO", "Hero MotoCorp", "AUTO", 4350, 1.0, False),
]

INDICES = [
    ("NIFTY50", "Nifty 50", 24000.0),
    ("BANKNIFTY", "Nifty Bank", 51500.0),
]

NEWS_TEMPLATES = [
    ("{name} quarterly results beat street estimates; management raises margin guidance", 0.75, 0.85),
    ("{name} reports in-line quarter; management flags margin pressure from input costs", 0.05, 0.8),
    ("{name} misses estimates on weak volume growth; stock under review by desks", -0.7, 0.85),
    ("Brokerage initiates coverage on {name} with positive stance, cites balance-sheet strength", 0.55, 0.7),
    ("Brokerage cuts target price on {name} citing demand slowdown", -0.5, 0.65),
    ("{name} announces capacity expansion plan; capex to be funded via internal accruals", 0.4, 0.75),
    ("{name} board approves buyback at premium to market price", 0.6, 0.8),
    ("Promoter stake sale reported in {name}; overhang concerns flagged by traders", -0.6, 0.6),
    ("{name} receives large order win; execution ramp expected over 4 quarters", 0.65, 0.75),
    ("Regulatory review opened against {name}; company says cooperating fully", -0.55, 0.7),
    ("Sector tailwind: government incentives likely to benefit {name}", 0.45, 0.55),
    ("{name} management guides flat growth for the year at analyst meet", -0.1, 0.85),
]
MOCK_NEWS_SOURCES = [("MockWire", 0.5), ("SynthET News", 0.6), ("TestNews Daily", 0.45),
                     ("AlphaSim Desk", 0.7), ("Virtual Press Trust", 0.55)]


def _rng(seed_text: str) -> random.Random:
    return random.Random(zlib.crc32(seed_text.encode()) & 0xFFFFFFFF)


def _round2(x: float) -> float:
    return round(x + 1e-9, 2)


def generate_daily(days: int, end_date: datetime, seed_text: str, base_price: float,
                   beta: float, market_rets: list[float] | None = None,
                   sector_shock: float = 0.0) -> list[dict]:
    """Regime-switching GBM daily bars ending on end_date (IST)."""
    rng = _rng(seed_text)
    # walk backwards from end to start so the LAST price lands near base_price
    rets: list[float] = []
    regime_left = 0
    drift, vol = 0.0, 0.012
    for i in range(days):
        if regime_left <= 0:
            regime_left = rng.randint(18, 55)
            kind = rng.random()
            if kind < 0.42:
                drift, vol = rng.uniform(0.0004, 0.0016), rng.uniform(0.008, 0.014)
            elif kind < 0.72:
                drift, vol = rng.uniform(-0.0004, 0.0004), rng.uniform(0.010, 0.016)
            else:
                drift, vol = rng.uniform(-0.0016, -0.0004), rng.uniform(0.014, 0.024)
        regime_left -= 1
        mr = market_rets[i] if market_rets is not None else 0.0
        idio = rng.gauss(drift, vol)
        ret = idio * (1.0 if beta == 0 else 0.55) + beta * mr + sector_shock / days
        rets.append(ret)
    # build path so that compounded final price ≈ base_price: normalize at the end
    prices = [1.0]
    for r in rets:
        prices.append(prices[-1] * (1.0 + r))
    scale = base_price / prices[-1]
    bars = []
    ts = end_date - timedelta(days=days - 1)
    prev_close = prices[0] * scale
    for i, r in enumerate(rets):
        close = prices[i + 1] * scale
        gap = rng.gauss(0, 0.004)
        open_ = prev_close * (1 + gap)
        hi = max(open_, close) * (1 + rng.uniform(0.0005, 0.006 + abs(r)))
        lo = min(open_, close) * (1 - rng.uniform(0.0005, 0.006 + abs(r)))
        vol_base = 900_000 * rng.lognormvariate(0, 0.35)
        volume = int(vol_base * (0.75 + 5.0 * abs(r) + rng.random() * 0.5))
        bars.append({
            "ts": ts.isoformat(), "o": _round2(open_), "h": _round2(hi),
            "l": _round2(lo), "c": _round2(close), "v": volume,
        })
        prev_close = close
        ts += timedelta(days=1)
    return bars


def generate_market(days: int, end_date: datetime) -> dict:
    """NIFTY + BANKNIFTY + VIX + all stocks, with a shared market factor."""
    rng = _rng(f"MARKET::{days}::{end_date:%Y%m%d}")
    # NIFTY drives everything
    nifty = generate_daily(days, end_date, "NIFTY50", INDICES[0][2], 0.0, None)
    nifty_rets = [(b["c"] / p["c"] - 1.0) for p, b in zip([{"c": 1}] + nifty[:-1], nifty)]
    bank = generate_daily(days, end_date, "BANKNIFTY", INDICES[1][2], 0.0, nifty_rets)
    bank_rets = [(b["c"] / p["c"] - 1.0) for p, b in zip([{"c": 1}] + bank[:-1], bank)]

    # VIX: mean-reverting around realized vol * scale
    realized = [abs(r) for r in nifty_rets]
    vix_bars = []
    v = 13.0
    for i, b in enumerate(nifty):
        target = max(8.0, min(38.0, sum(realized[max(0, i - 9):i + 1]) / max(len(realized[max(0, i - 9):i + 1]), 1) ** 0.5 * 100 * 1.35))
        v = v + (target - v) * 0.25 + rng.gauss(0, 0.5)
        vix_bars.append({"ts": b["ts"], "o": _round2(v), "h": _round2(v * 1.03),
                         "l": _round2(v * 0.97), "c": _round2(v), "v": 0})

    out = {
        "NIFTY50": nifty, "BANKNIFTY": bank, "INDIAVIX": vix_bars,
    }
    sector_shocks = {}
    for s in SECTORS:
        sector_shocks[s] = rng.uniform(-0.10, 0.16)
    for sym, name, sector, price, beta, fno in UNIVERSE:
        shock = sector_shocks[sector] if rng.random() < 0.5 else 0.0
        mr = nifty_rets if sector != "BANK" else bank_rets
        out[sym] = generate_daily(days, end_date, sym, price, beta, mr, shock)
    return out


def generate_intraday(daily_bars: list[dict], n_days: int = 8, seed_text: str = "INTRADAY") -> list[dict]:
    """5-minute bars for the last n_days sessions, bridging open→close."""
    rng = _rng(seed_text)
    out = []
    for day in daily_bars[-n_days:]:
        d0 = datetime.fromisoformat(day["ts"])
        o, c, h, l = day["o"], day["c"], day["h"], day["l"]
        steps = 75  # 09:15 to 15:30 = 375 min / 5
        start = d0.replace(hour=9, minute=15, second=0, microsecond=0)
        # brownian bridge
        drift_total = math.log(c / o)
        path = []
        for i in range(steps + 1):
            t = i / steps
            bridge = drift_total * t
            noise = rng.gauss(0, 0.0016) * math.sqrt(t * (1 - t) * steps) if 0 < t < 1 else 0.0
            path.append(o * math.exp(bridge + noise))
        path[0], path[-1] = o, c
        for i in range(steps):
            p0, p1 = path[i], path[i + 1]
            hh = max(p0, p1) * (1 + rng.uniform(0, 0.0012))
            ll = min(p0, p1) * (1 - rng.uniform(0, 0.0012))
            hh, ll = min(hh, h * 1.0005), max(ll, l * 0.9995)
            # U-shaped volume
            t = i / steps
            ushape = 1.0 + 1.6 * (abs(t - 0.5) ** 1.5)
            vol = int(rng.lognormvariate(0, 0.3) * 2600 * ushape)
            ts = start + timedelta(minutes=5 * i)
            out.append({"ts": ts.isoformat(), "o": _round2(p0), "h": _round2(hh),
                        "l": _round2(ll), "c": _round2(p1), "v": vol})
    return out


def generate_news(now: datetime, n_items: int = 60) -> list[dict]:
    rng = _rng(f"NEWS::{now:%Y%m%d%H}")
    GENERAL_TEMPLATES = [
        ("Nifty 50 ends lower for third straight session; breadth remains weak", -0.45),
        ("Banking stocks see buying interest ahead of policy decision", 0.4),
        ("Markets consolidate in a narrow range; volumes below average", 0.0),
        ("Global risk-off tone weighs on exporters; IT index under pressure", -0.5),
        ("Midcaps outperform largecaps on strong domestic flows", 0.45),
    ]
    items = []
    for i in range(n_items):
        if i % 3 == 0:
            tmpl, sent = rng.choice(GENERAL_TEMPLATES)
            src, src_rel = rng.choice(MOCK_NEWS_SOURCES)
            age_hours = rng.uniform(1, 120)
            items.append({
                "symbol": None,
                "headline": tmpl,
                "summary": "Simulated market-wide wire item generated for software testing.",
                "source": src, "sourceType": "MOCK",
                "sentiment": round(max(-1.0, min(1.0, sent + rng.gauss(0, 0.1))), 2),
                "reliability": round(src_rel, 2),
                "publishedAt": (now - timedelta(hours=age_hours)).isoformat(),
                "stale_hours": round(age_hours, 1),
            })
            continue
        sym, name, sector, _, _, fno = rng.choice(UNIVERSE)
        tmpl, sentiment, reliability = rng.choice(NEWS_TEMPLATES)
        headline = tmpl.format(name=name)
        src, src_rel = rng.choice(MOCK_NEWS_SOURCES)
        age_hours = rng.uniform(1, 120)
        published = now - timedelta(hours=age_hours)
        items.append({
            "symbol": sym,
            "headline": headline,
            "summary": f"Simulated wire item generated for software testing. Sector: {sector}.",
            "source": src,
            "sourceType": "MOCK",
            "sentiment": round(max(-1.0, min(1.0, sentiment + rng.gauss(0, 0.15))), 2),
            "reliability": round(src_rel, 2),
            "publishedAt": published.isoformat(),
            "stale_hours": round(age_hours, 1),
        })
    return items


def generate_events(now: datetime) -> list[dict]:
    rng = _rng(f"EVENTS::{now:%Y%m%d}")
    events = []
    d = now
    # monthly CPI (12th), RBI policy (every ~2 months), quarterly GDP, budget Feb 1
    for k in range(1, 5):
        nxt = (d.replace(day=12, hour=17, minute=30) if d.day <= 12
               else (d.replace(day=12, hour=17, minute=30, month=d.month + 1) if d.month < 12 else d.replace(year=d.year + 1, month=1, day=12, hour=17, minute=30)))
        events.append({"title": "MoSPI CPI Inflation print", "category": "INFLATION",
                       "eventDate": nxt.isoformat(), "impact": "HIGH",
                       "affectedSectors": ["BANK", "FMCG", "AUTO"],
                       "gapRiskNote": "Rate-sensitive names can gap on the print."})
        break
    # next 4 weekly expiries (Thursdays) — labeled generically
    cur = d
    found = 0
    while found < 4:
        cur += timedelta(days=1)
        if cur.weekday() == 3:  # Thursday
            events.append({"title": "Weekly index options expiry", "category": "EXPIRY",
                           "eventDate": cur.replace(hour=15, minute=30).isoformat(),
                           "impact": "MEDIUM", "affectedSectors": ["FNO"],
                           "gapRiskNote": "Elevated pinning/volatility near expiry."})
            found += 1
    # RBI policy ~ every 8 weeks
    events.append({"title": "RBI Monetary Policy Committee decision", "category": "RBI_POLICY",
                   "eventDate": (d + timedelta(days=9)).replace(hour=10, minute=0).isoformat(),
                   "impact": "HIGH", "affectedSectors": ["BANK", "FINANCIALS", "AUTO"],
                   "gapRiskNote": "Policy outcome drives bank Nifty and rate sensitives."})
    events.append({"title": "Quarterly GDP release", "category": "GDP",
                   "eventDate": (d + timedelta(days=21)).replace(hour=17, minute=30).isoformat(),
                   "impact": "MEDIUM", "affectedSectors": ["ALL"], "gapRiskNote": None})
    # earnings windows for some symbols
    for sym, name, sector, *_ in rng.sample(UNIVERSE, 8):
        when = d + timedelta(days=rng.uniform(2, 25))
        events.append({"title": f"{name} quarterly earnings", "category": "EARNINGS",
                       "eventDate": when.replace(hour=16, minute=0).isoformat(),
                       "impact": "HIGH", "affectedSectors": [sector],
                       "gapRiskNote": f"{sym} can gap several percent on results."})
    return events


def generate_chain(symbol: str, spot: float, now: datetime, seed_text: str | None = None) -> dict:
    rng = _rng(seed_text or f"CHAIN::{symbol}::{now:%Y%m%d}")
    step = 10 if spot < 500 else (20 if spot < 2000 else (50 if spot < 10000 else 100))
    atm = round(spot / step) * step
    expiry = now + timedelta(days=(3 - now.weekday()) % 7 or 7)  # nearest Thursday-ish
    t = max((expiry - now).total_seconds() / (365 * 24 * 3600), 1.5 / 365)
    chain = []
    base_iv = 0.14 + rng.uniform(-0.02, 0.04)
    for k in range(-7, 8):
        strike = atm + k * step
        for opt in ("CE", "PE"):
            moneyness = (strike - spot) / spot
            iv = max(0.06, base_iv + 0.55 * abs(moneyness) * (1.6 if opt == "PE" else 1.0) - 0.02 * (1 - abs(moneyness) * 8 if abs(moneyness) < 0.125 else 0))
            from .fno import bs_greeks
            g = bs_greeks(spot, strike, t, 0.065, iv, opt)
            ltp = max(g["price"], 0.05)
            dist = abs(k)
            oi = int(max(200, 5200 * math.exp(-dist / 3.2) * rng.uniform(0.7, 1.4)))
            spread = max(0.05, ltp * rng.uniform(0.001, 0.005))
            ltp_prev = _round2(max(ltp * (1 + rng.uniform(-0.12, 0.12)), 0.05))
            chain.append({
                "strike": strike, "option": opt, "ltp": _round2(ltp),
                "ltp_prev": ltp_prev,
                "oi": oi, "oi_prev": int(oi * rng.uniform(0.82, 1.18)),
                "volume": int(oi * rng.uniform(0.2, 0.9)),
                "iv": round(iv, 4), "bid": _round2(max(ltp - spread, 0.05)),
                "ask": _round2(ltp + spread), "expiry": expiry.isoformat(),
                "delta": g["delta"], "gamma": g["gamma"], "theta": g["theta"], "vega": g["vega"],
            })
    return {"symbol": symbol, "spot": _round2(spot), "expiry": expiry.isoformat(),
            "chain": chain, "source": "MOCK",
            "note": "Synthetic chain for software testing — NOT real market data."}


def generate_all(days: int = 500, now: datetime | None = None) -> dict:
    now = now or datetime.now(IST)
    daily = generate_market(days, now)
    intraday = {}
    for sym in ["NIFTY50", "BANKNIFTY"] + [s for s, *_ in UNIVERSE[:12]]:
        intraday[sym] = generate_intraday(daily[sym], 6, f"I::{sym}")
    return {
        "generated_at": now.isoformat(),
        "days": days,
        "daily": daily,
        "intraday": intraday,
        "news": generate_news(now),
        "events": generate_events(now),
        "chains": {
            "NIFTY50": generate_chain("NIFTY50", daily["NIFTY50"][-1]["c"], now),
            "BANKNIFTY": generate_chain("BANKNIFTY", daily["BANKNIFTY"][-1]["c"], now),
        },
        "universe": [
            {"symbol": s, "name": n, "sector": sec, "lotSize": 1, "hasFno": f,
             "yahooSymbol": f"{s}.NS", "exchange": "NSE", "segment": "EQ"}
            for s, n, sec, _, _, f in UNIVERSE
        ] + [
            {"symbol": "NIFTY50", "name": "Nifty 50", "sector": "INDEX", "lotSize": 25,
             "hasFno": True, "yahooSymbol": "^NSEI", "exchange": "NSE", "segment": "INDEX"},
            {"symbol": "BANKNIFTY", "name": "Nifty Bank", "sector": "INDEX", "lotSize": 15,
             "hasFno": True, "yahooSymbol": "^NSEBANK", "exchange": "NSE", "segment": "INDEX"},
            {"symbol": "INDIAVIX", "name": "India VIX", "sector": "INDEX", "lotSize": 1,
             "hasFno": False, "yahooSymbol": None, "exchange": "NSE", "segment": "INDEX"},
        ],
        "labels": {"source": "MOCK", "note": "All generated data is simulated for testing."},
    }
