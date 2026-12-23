#!/usr/bin/env python3
"""Phase 2 research probe: NSE official MCP service (mcp.nseindia.in).

Protocol: MCP Streamable HTTP (JSON-RPC 2.0 over POST), per the official
documentation at https://www.nseindia.com/nse-mcp.

Politeness: one initialize + one initialized notification + one tools/list
+ at most ONE read-only tools/call per endpoint. No retries, no hammering,
honest client identification. This is informational research use only,
consistent with NSE's stated MCP usage scope.
"""
import json
import time
import urllib.request
import urllib.error

ENDPOINTS = [
    ("NSE_BHAVCOPY", "https://mcp.nseindia.in/bhavcopy/cm/mcp"),
    ("NSE_CM_MARKET", "https://mcp.nseindia.in/cmmkt/mcp"),
]
UA = "ProjectAlpha-DataAudit/1.0 (compliance research; single polite probe)"


def post(url, payload, session_id=None, timeout=25):
    headers = {
        "Content-Type": "application/json",
        "Accept": "application/json, text/event-stream",
        "User-Agent": UA,
    }
    if session_id:
        headers["Mcp-Session-Id"] = session_id
    data = json.dumps(payload).encode()
    req = urllib.request.Request(url, data=data, headers=headers, method="POST")
    t0 = time.time()
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            body = resp.read().decode("utf-8", "replace")
            return resp.status, dict(resp.headers), body, time.time() - t0
    except urllib.error.HTTPError as e:
        return e.code, dict(e.headers), e.read().decode("utf-8", "replace")[:800], time.time() - t0
    except Exception as e:
        return None, {}, f"{type(e).__name__}: {e}", time.time() - t0


def parse_body(body):
    """Handle both application/json and text/event-stream (SSE) framing."""
    events = []
    for line in body.splitlines():
        if line.startswith("data:"):
            chunk = line[5:].strip()
            if chunk:
                try:
                    events.append(json.loads(chunk))
                except json.JSONDecodeError:
                    pass
    if events:
        return events
    try:
        return [json.loads(body)]
    except (json.JSONDecodeError, TypeError):
        return []


def guess_params(schema):
    """Build minimal valid params from an inputSchema for a read-only history call."""
    props = (schema or {}).get("properties") or {}
    out = {}
    for k in props:
        lk = k.lower()
        if lk in ("symbol", "ticker", "company", "stock"):
            out[k] = "RELIANCE"
        elif lk in ("index", "index_name"):
            out[k] = "NIFTY 50"
        elif lk in ("start_date", "from", "from_date", "startdate"):
            out[k] = "2026-10-01"
        elif lk in ("end_date", "to", "to_date", "enddate"):
            out[k] = "2026-10-31"
        elif lk in ("days", "period", "lookback", "limit"):
            out[k] = 10
        elif lk in ("months",):
            out[k] = 1
        elif lk in ("date",):
            out[k] = "2026-11-10"
        elif lk in ("type", "kind"):
            out[k] = "equity"
    return out


for name, url in ENDPOINTS:
    print("=" * 78)
    print(f"[{name}] {url}")
    print("=" * 78)

    # 1. initialize
    init = {"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {
        "protocolVersion": "2025-03-26", "capabilities": {},
        "clientInfo": {"name": "project-alpha-data-audit", "version": "0.1.0"}}}
    status, headers, body, dt = post(url, init)
    print(f"1) initialize            -> HTTP {status}  ({dt:.2f}s)")
    sid = None
    for hk in ("Mcp-Session-Id", "mcp-session-id", "Mcp-Session-Id".lower()):
        if hk in headers:
            sid = headers[hk]
            break
    print(f"   session id: {sid}")
    for m in parse_body(body):
        if m.get("id") == 1 and "result" in m:
            r = m["result"]
            print(f"   serverInfo: {json.dumps(r.get('serverInfo', {}))}")
            print(f"   protocolVersion: {r.get('protocolVersion')}")
            instr = (r.get("instructions") or "")[:700]
            print(f"   instructions: {instr}")
    if status != 200:
        print(f"   BODY: {body[:400]}")
        continue

    # 2. initialized notification
    note = {"jsonrpc": "2.0", "method": "notifications/initialized"}
    s2, _, b2, dt = post(url, note, sid)
    print(f"2) initialized (notify)  -> HTTP {s2}  ({dt:.2f}s)")

    # 3. tools/list
    tl = {"jsonrpc": "2.0", "id": 2, "method": "tools/list"}
    s3, _, b3, dt = post(url, tl, sid)
    print(f"3) tools/list            -> HTTP {s3}  ({dt:.2f}s)")
    tools = []
    for m in parse_body(b3):
        if m.get("id") == 2 and "result" in m:
            tools = m["result"].get("tools", [])
    print(f"   TOOL COUNT: {len(tools)}")
    for t in tools:
        props = list(((t.get("inputSchema") or {}).get("properties") or {}).keys())
        req = (t.get("inputSchema") or {}).get("required", [])
        desc = (t.get("description") or "").replace("\n", " ")[:100]
        print(f"   - {t['name']}  [{','.join(props)}] required={req}")
        print(f"       {desc}")

    # 4. one read-only tools/call — representative capability check
    if tools:
        pick = None
        for cand in ("get_stock_history", "get_ltp_by_date", "get_market_status",
                     "get_index_snapshot", "get_market_breadth"):
            for t in tools:
                if t["name"] == cand:
                    pick = t
                    break
            if pick:
                break
        if not pick:
            pick = tools[0]
        params = guess_params(pick.get("inputSchema"))
        call = {"jsonrpc": "2.0", "id": 3, "method": "tools/call",
                "params": {"name": pick["name"], "arguments": params}}
        s4, _, b4, dt = post(url, call, sid)
        print(f"4) tools/call {pick['name']} {params}")
        print(f"   -> HTTP {s4}  ({dt:.2f}s)")
        for m in parse_body(b4):
            if m.get("id") == 3:
                res = m.get("result", {})
                content = json.dumps(res.get("content", res))[:1200]
                print(f"   isError: {res.get('isError', False)}")
                print(f"   content: {content}")
            if "error" in m and m.get("id") == 3:
                print(f"   ERROR: {json.dumps(m['error'])[:500]}")
    print()
    time.sleep(2)

print("PROBE COMPLETE")
