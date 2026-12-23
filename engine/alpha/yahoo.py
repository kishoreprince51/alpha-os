"""Unofficial Yahoo Finance adapter (labeled UNOFFICIAL — never used for orders).

Uses the public chart endpoint with a browser-like User-Agent, strict timeouts
and retry/backoff. All failures degrade gracefully to structured errors so the
UI can show "DATA UNAVAILABLE" instead of inventing prices.
"""
from __future__ import annotations

import json
import time
import urllib.error
import urllib.request

UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/124.0 Safari/537.36")


def _get(url: str, timeout: float = 8.0, retries: int = 2) -> dict:
    last_err = None
    for attempt in range(retries + 1):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json"})
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            last_err = f"HTTP_{e.code}"
            if e.code == 429:
                # rate limited — back off longer, then give up (compliant behavior)
                time.sleep(1.5 * (attempt + 1))
            elif e.code in (403, 404):
                raise ConnectionError(last_err) from e
            else:
                time.sleep(0.5 * (attempt + 1))
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as e:
            last_err = type(e).__name__
            time.sleep(0.5 * (attempt + 1))
    raise ConnectionError(last_err or "UNKNOWN_NETWORK_ERROR")


def quote(yahoo_symbol: str) -> dict:
    """Latest quote meta. Returns labeled dict; raises ConnectionError on failure."""
    data = _get(f"https://query1.finance.yahoo.com/v8/finance/chart/{urllib.request.quote(yahoo_symbol)}"
                f"?range=1d&interval=1m")
    r = data["chart"]["result"][0]
    meta = r["meta"]
    return {
        "symbol": yahoo_symbol,
        "price": float(meta.get("regularMarketPrice", 0.0)),
        "previous_close": meta.get("chartPreviousClose"),
        "currency": meta.get("currency"),
        "exchange": meta.get("exchangeName"),
        "ts": int(meta.get("regularMarketTime", 0)),
        "source": "YAHOO",
        "official": False,
        "label": "UNOFFICIAL — not licensed from NSE/BSE; not for redistribution or orders",
    }


def daily_bars(yahoo_symbol: str, rng_days: int = 365) -> list[dict]:
    """Daily OHLC bars (1y default). raises ConnectionError on failure."""
    data = _get(f"https://query1.finance.yahoo.com/v8/finance/chart/{urllib.request.quote(yahoo_symbol)}"
                f"?range={rng_days}d&interval=1d")
    r = data["chart"]["result"][0]
    ts = r.get("timestamp") or []
    q = r.get("indicators", {}).get("quote", [{}])[0]
    bars = []
    for i, t in enumerate(ts):
        c = (q.get("close") or [None] * len(ts))[i]
        if c is None:
            continue
        bars.append({
            "ts": time.strftime("%Y-%m-%dT%H:%M:%S+05:30", time.gmtime(t + 19800)),
            "o": float((q.get("open") or [0] * len(ts))[i] or c),
            "h": float((q.get("high") or [0] * len(ts))[i] or c),
            "l": float((q.get("low") or [0] * len(ts))[i] or c),
            "c": float(c),
            "v": float((q.get("volume") or [0] * len(ts))[i] or 0),
        })
    return bars
