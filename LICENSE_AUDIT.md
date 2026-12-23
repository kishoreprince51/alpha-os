# LICENSE_AUDIT.md

Audit date: 2026-12-18.

## QuantDinger

- Root LICENSE: Apache License 2.0 (`LICENSES/Apache-2.0.txt`).
- MCP server (`mcp_server/`): Apache-2.0 (own LICENSE).
- CLI (`cli/`): LICENSE present (verify SPDX before redistribution).
- Desktop/mobile frontends (separate repos): Apache-2.0 per README.
- Attribution: preserve LICENSE + NOTICE; modified files must be marked; do not use trademarks (see TRADEMARKS.md).
- Dependencies: Flask, pandas, TA-Lib, etc. have their own licenses; review before redistribution. No dependency is bundled into Alpha OS by this integration.

## Other sources referenced

| Source | License | Action |
|---|---|---|
| Market Lab | MIT | Attribution required; not cloned |
| PyneCore strategies/skills | MIT (parent; check per Pine script) | Not cloned |
| QLib | MIT | Not cloned |
| TradingAgents | Apache-2.0 | Not cloned |
| Options Strategy Radar | NO LICENSE FILE | Do not copy source |
| OpenBB | Apache-2.0 current / V4 packages AGPL-3.0 | Not cloned; verify version |
| awesome-trading-agents | directory | Research only |

## Encoded controls

- `StrategyRegistry.transition(..., "LICENSE_VERIFIED")` refuses without a license.
- Sync engine license gate: ALLOWED / REVIEW / BLOCKED; missing license blocks sync.
- `quantdinger_adapter` records Apache-2.0 + attribution requirement on every registered strategy.

## Verdict

QuantDinger integration is license-compatible (Apache-2.0) with attribution. No restricted code was copied. No third-party dependency was installed in this phase.
