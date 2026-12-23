#!/usr/bin/env python3
"""Single polite reachability probe for the adopted free sources.
One attempt per endpoint, honest UA, no retries. Records honest results only."""
import json, time, urllib.request, urllib.error

UA = "ProjectAlpha-MarketDataDept/1.0 (single polite reachability probe)"
RESULTS = []

def probe(name, url, payload=None, headers=None, timeout=20):
    h = {"User-Agent": UA, "Accept": "application/json"}
    if headers: h.update(headers)
    data = json.dumps(payload).encode() if payload is not None else None
    if data: h["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=data, headers=h, method="POST" if data else "GET")
    t0 = time.time()
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            body = r.read().decode("utf-8", "replace")
            RESULTS.append((name, r.status, round(time.time()-t0, 2), body[:400]))
            return r.status, dict(r.headers), body
    except urllib.error.HTTPError as e:
        RESULTS.append((name, e.code, round(time.time()-t0, 2), e.read().decode("utf-8","replace")[:300]))
        return e.code, dict(e.headers), ""
    except Exception as e:
        RESULTS.append((name, None, round(time.time()-t0, 2), f"{type(e).__name__}: {e}"))
        return None, {}, ""

def parse_mcp(body):
    ev = []
    for line in body.splitlines():
        if line.startswith("data:"):
            try: ev.append(json.loads(line[5:].strip()))
            except Exception: pass
    if ev: return ev
    try: return [json.loads(body)]
    except Exception: return []

# 1. TejHQ keyless REST
probe("TEJAPI-status", "https://api.tejhq.dev/v1/status")
probe("TEJAPI-ohlcv", "https://api.tejhq.dev/v1/ohlcv/nse/RELIANCE?from=2026-11-01&to=2026-11-11")

# 2. Yahoo v8 chart (unofficial)
probe("YAHOO-chart", "https://query1.finance.yahoo.com/v8/finance/chart/RELIANCE.NS?range=5d&interval=1d")

# 3. NSE MCP-CM (initialize only + one index quote)
st, hd, _ = probe("MCP-CM-init", "https://mcp.nseindia.in/cmmkt/mcp",
    {"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","capabilities":{},
     "clientInfo":{"name":"project-alpha-market-data-dept","version":"0.1.0"}}},
    {"Accept":"application/json, text/event-stream"})
if st == 200:
    sid = hd.get("Mcp-Session-Id") or hd.get("mcp-session-id")
    time.sleep(1)
    probe("MCP-CM-index-quote", "https://mcp.nseindia.in/cmmkt/mcp",
        {"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"cm_get_index_quote","arguments":{"indexName":"NIFTY 50"}}},
        {"Accept":"application/json, text/event-stream", "Mcp-Session-Id": sid or ""})

# 4. NSE MCP-BH (initialize only + one LTP)
st2, hd2, _ = probe("MCP-BH-init", "https://mcp.nseindia.in/bhavcopy/cm/mcp",
    {"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","capabilities":{},
     "clientInfo":{"name":"project-alpha-market-data-dept","version":"0.1.0"}}},
    {"Accept":"application/json, text/event-stream"})
if st2 == 200:
    sid2 = hd2.get("Mcp-Session-Id") or hd2.get("mcp-session-id")
    time.sleep(1)
    probe("MCP-BH-ltp", "https://mcp.nseindia.in/bhavcopy/cm/mcp",
        {"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"get_ltp_by_date","arguments":{"symbol":"TCS","date":"2026-11-10"}}},
        {"Accept":"application/json, text/event-stream", "Mcp-Session-Id": sid2 or ""})

print()
print("=" * 90)
for name, st_, dt, body in RESULTS:
    print(f"{name:22} HTTP {st_}  {dt:>5}s  {body[:220]}")
