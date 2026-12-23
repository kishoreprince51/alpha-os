# NSE MCP Integration Report

## Servers integrated
1. NSE CM Market (live-ish, 1–3 min delayed) — https://mcp.nseindia.in/cmmkt/mcp
2. NSE Bhavcopy (EOD history, 5 years) — https://mcp.nseindia.in/bhavcopy/cm/mcp

## Transport
Streamable HTTP (JSON-RPC 2.0 over POST). Responses are JSON or SSE-framed. Protocol 2025-03-26. No auth (NSE MCP is public, no API key). Stateful sessions via Mcp-Session-Id header. DELETE not supported.

## Connection verification (real execution)
- NSE_MCP_CM: HTTP 200 initialize, serverInfo "cm-market-mcp v1.0.0", 18 tools discovered. Test connection via app returned ok=true, latency ~4271ms. Probe cm_get_index_quote returned real NIFTY data.
- NSE_MCP_BH: HTTP 200 initialize, serverInfo "nse-bhavcopy-redis-mcp v1.0.0", 25 tools discovered. Test connection via app returned ok=true, latency ~3259ms. Probe get_ltp_by_date TCS returned 2540.

## Discovered tools
- Bhavcopy: 25 tools (get_stock_history, get_ltp_by_date, get_market_breadth, get_market_mood, get_index_snapshot, get_top_movers, get_corporate_actions, etc.)
- CM Market: 18 tools (cm_get_stock_quote, cm_get_index_quote, nse_get_market_movers, cm_get_data_status, cm_get_allstocks_status, etc.)

## App integration points
- src/lib/market-data/mcp-client.ts: MCP_ENDPOINTS, mcpInitialize, mcpCall, mcpSessionInfo (both servers, separate sessions).
- src/lib/market-data/adapters/nse-mcp.ts: NSE_MCP_CM_CAPABILITY, NSE_MCP_BH_CAPABILITY, nseMcpCmQuote, nseMcpBhLtp, nseMcpTest.
- src/lib/market-data/registry.ts: registers both as providers; testProviderConnection routes to nseMcpTest.
- API: POST /api/market-data/sources {action:"test", provider:"NSE_MCP_CM"|"NSE_MCP_BH"}; GET /api/market-data/connections shows mcpSessions.
- UI: market-data-office shows provider table + MCP sessions live line.

## Honesty / data integrity
- CM data labelled DELAYED (1–3 min crawl), never live. Bhavcopy labelled HISTORICAL/EOD. Both INFORMATIONAL_ONLY permission category. No live trading use.

## Remaining limitations
- Neither server covers F&O, FII/DII flows, or news.
- NSE MCP does not replace broker market-data feed or trading API. Live trading stays disabled in code.
- No dedicated Settings→Integrations→NSE MCP card yet (status visible in Market Data office).