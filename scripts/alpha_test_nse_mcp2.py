#!/usr/bin/env python3
"""Follow-up: corrected NSE MCP capability checks (read-only, informational).

Bhavcopy server: EOD index snapshot, market breadth, market mood (India VIX).
CM Market server: data freshness status, live NIFTY 50 index quote.
"""
import json
import time
import urllib.request

UA = "ProjectAlpha-DataAudit/1.0 (compliance research)"


def post(url, payload, session_id=None, timeout=25):
    headers = {"Content-Type": "application/json",
               "Accept": "application/json, text/event-stream",
               "User-Agent": UA}
    if session_id:
        headers["Mcp-Session-Id"] = session_id
    req = urllib.request.Request(url, data=json.dumps(payload).encode(),
                                 headers=headers, method="POST")
    t0 = time.time()
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.status, dict(resp.headers), resp.read().decode("utf-8", "replace"), time.time() - t0


def parse(body):
    evs = []
    for line in body.splitlines():
        if line.startswith("data:"):
            try:
                evs.append(json.loads(line[5:].strip()))
            except json.JSONDecodeError:
                pass
    if evs:
        return evs
    try:
        return [json.loads(body)]
    except json.JSONDecodeError:
        return []


def session(url):
    init = {"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {
        "protocolVersion": "2025-03-26", "capabilities": {},
        "clientInfo": {"name": "project-alpha-data-audit", "version": "0.1.0"}}}
    s, h, b, _ = post(url, init)
    sid = h.get("Mcp-Session-Id") or h.get("mcp-session-id")
    post(url, {"jsonrpc": "2.0", "method": "notifications/initialized"}, sid)
    return sid


def call(url, sid, tool, args, trim=1400):
    s, _, b, dt = post(url, {"jsonrpc": "2.0", "id": 9, "method": "tools/call",
                             "params": {"name": tool, "arguments": args}}, sid)
    out = []
    for m in parse(b):
        if m.get("id") == 9:
            res = m.get("result", {})
            txt = ""
            for c in res.get("content", []):
                if c.get("type") == "text":
                    txt += c.get("text", "")
            print(f"  -> HTTP {s} ({dt:.2f}s) isError={res.get('isError', False)}")
            print(f"  {txt[:trim]}")
    return


BH = "https://mcp.nseindia.in/bhavcopy/cm/mcp"
CM = "https://mcp.nseindia.in/cmmkt/mcp"

print("=== BHAVCOPY SERVER — EOD capability checks (2026-11-10) ===")
sid = session(BH)
print("[get_index_snapshot] filter=NIFTY 50, date=2026-11-10")
call(BH, sid, "get_index_snapshot", {"date": "2026-11-10", "filter": "NIFTY 50"}, 900)
time.sleep(1)
print("[get_market_breadth] date=2026-11-10")
call(BH, sid, "get_market_breadth", {"date": "2026-11-10"}, 700)
time.sleep(1)
print("[get_market_mood] date=2026-11-10")
call(BH, sid, "get_market_mood", {"date": "2026-11-10"}, 900)
time.sleep(1)
print("[get_ltp_by_date] symbol=TCS, date=2026-11-10")
call(BH, sid, "get_ltp_by_date", {"symbol": "TCS", "date": "2026-11-10"}, 500)

print()
print("=== CM MARKET SERVER — freshness + live index ===")
sid2 = session(CM)
print("[cm_get_data_status]")
call(CM, sid2, "cm_get_data_status", {}, 700)
time.sleep(1)
print("[cm_get_index_quote] indexName=NIFTY 50")
call(CM, sid2, "cm_get_index_quote", {"indexName": "NIFTY 50"}, 700)
print("DONE")
