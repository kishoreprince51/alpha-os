# QUANTDINGER_INTEGRATION.md

Audit date: 2026-12-18.

## Official resources

- Strategies: https://quantdinger.com/strategies/index.html (reported 205 Python strategies, BTC/USDT perpetual)
- Indicators: https://quantdinger.com/indicators/index.html (reported 444 Python indicators)
- MCP catalog: https://quantdinger.com/mcp/index.html (reported 80 MCP tools)
- GitHub: https://github.com/OpenByteInc/QuantDinger (Apache-2.0, v7.0.5)
- Docs: https://quantdinger.com/developers/index.html

Counts are dynamic references only — never hardcoded as permanent totals. The sync/indicator/MCP layers discover actual counts at runtime.

## Separate adapters (design + implemented parts)

| Adapter | Status | Notes |
|---|---|---|
| QuantDinger strategies | Registry + sync category `TRADING_STRATEGIES` | Actual catalog not fetched (no official export/network in this environment) |
| QuantDinger indicators | `alpha_indicator_intelligence` catalog + validation | Native indicators registered and validated; imported QuantDinger indicators pending source access |
| QuantDinger MCP | `engine/alpha/mcp_registry.py` + connector design | Dynamic tools/list discovery, READ-only default, TRADE disabled; live server not connected |
| QuantDinger factors | Category `QUANT_FACTORS` | Research only |
| QuantDinger documentation | Category `DOCUMENTATION` | Indexed on sync |

## Rules

- Do not assume every indicator is an executable strategy. Chart-only indicators remain separate from Strategy API V2.
- Do not scrape unauthorized sources. Use official access/exports.
- Verify each strategy's license before import.
- Preserve attribution and upstream history.
- Live trading remains disabled.

## Honest status

Catalog inventory: NOT FETCHED. Adapters/categories/registries: IMPLEMENTED. MCP live connection: pending package and credentials.
