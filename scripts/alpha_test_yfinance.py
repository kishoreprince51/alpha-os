#!/usr/bin/env python3
"""Phase 5 research probe: yfinance behaviour for Indian symbols.

Tests: symbol conventions, availability of key indices, quote freshness
(delay measurement vs wall clock), daily and intraday history, currency
metadata. Single run, no loops. yfinance is an UNOFFICIAL Yahoo client —
results are recorded as such and never treated as exchange feeds.
"""
import json
from datetime import datetime, timezone, timedelta

IST = timezone(timedelta(hours=5, minutes=30))
NOW = datetime.now(IST)
print(f"Probe time: {NOW.isoformat()}")

try:
    import yfinance as yf
except ImportError:
    raise SystemExit("yfinance not installed — run: pip install yfinance")

import warnings
warnings.filterwarnings("ignore")

SYMBOLS = [
    ("NIFTY 50 index", "^NSEI"),
    ("NIFTY BANK index", "^NSEBANK"),
    ("SENSEX index", "^BSESN"),
    ("India VIX", "^INDIAVIX"),
    ("NIFTY FIN SERVICE (FINNIFTY proxy)", "NIFTY_FIN_SERVICE.NS"),
    ("NIFTY MID SELECT (MIDCPNIFTY proxy)", "NIFTY_MID_SELECT.NS"),
    ("RELIANCE equity NSE", "RELIANCE.NS"),
    ("RELIANCE equity BSE", "RELIANCE.BO"),
]

for label, sym in SYMBOLS:
    print("-" * 78)
    print(f"[{label}] {sym}")
    try:
        t = yf.Ticker(sym)
        fi = t.fast_info
        last = None
        try:
            last = fi["last_price"]
        except Exception:
            pass
        cur = None
        try:
            cur = fi["currency"]
        except Exception:
            pass
        print(f"  fast_info: last={last} currency={cur}")
        h = t.history(period="5d", interval="1d")
        if h is not None and len(h):
            h.index = h.index.tz_convert(IST)
            print(f"  daily bars returned: {len(h)}; last 3 sessions:")
            print(h.tail(3)[["Open", "High", "Low", "Close", "Volume"]].to_string())
            print(f"  last bar session: {h.index[-1]}")
        else:
            print("  daily bars: NONE RETURNED")
    except Exception as e:
        print(f"  FAILED: {type(e).__name__}: {str(e)[:300]}")

# --- quote freshness / delay measurement (chart meta, same path our engine uses) ---
print("-" * 78)
print("[Quote freshness] RELIANCE.NS via v8 chart endpoint (same as engine/alpha/yahoo.py)")
try:
    import urllib.request
    url = ("https://query1.finance.yahoo.com/v8/finance/chart/RELIANCE.NS"
           "?range=1d&interval=1m")
    req = urllib.request.Request(url, headers={
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
                      "(KHTML, like Gecko) Chrome/124.0 Safari/537.36",
        "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=15) as resp:
        d = json.loads(resp.read().decode())
    meta = d["chart"]["result"][0]["meta"]
    mt = datetime.fromtimestamp(meta.get("regularMarketTime", 0), tz=IST)
    age_min = (NOW - mt).total_seconds() / 60
    print(f"  regularMarketPrice: {meta.get('regularMarketPrice')} "
          f"{meta.get('currency')} (exchange={meta.get('exchangeName')})")
    print(f"  regularMarketTime : {mt.isoformat()}  (age {age_min:.0f} min)")
    print(f"  currentTradingPeriod flag: {meta.get('currentTradingPeriod', {}).get('regular', {}).get('timezone', 'n/a')}")
except Exception as e:
    print(f"  FAILED: {type(e).__name__}: {str(e)[:300]}")

# --- intraday availability ---
print("-" * 78)
print("[Intraday] RELIANCE.NS 5m x 1d")
try:
    t = yf.Ticker("RELIANCE.NS")
    h = t.history(period="1d", interval="5m")
    if h is not None and len(h):
        h.index = h.index.tz_convert(IST)
        print(f"  5m bars: {len(h)}; window {h.index[0]} -> {h.index[-1]}")
    else:
        print("  5m bars: NONE RETURNED")
except Exception as e:
    print(f"  FAILED: {type(e).__name__}: {str(e)[:300]}")

print()
print("PROBE COMPLETE")
