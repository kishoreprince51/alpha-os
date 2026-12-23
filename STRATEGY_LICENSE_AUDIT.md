# STRATEGY_LICENSE_AUDIT.md

Audit date: 2026-12-18. License status per candidate source.

| Source | License | Redistribution | Decision |
|---|---|---|---|
| QuantDinger strategy catalog | Per-strategy / site terms (not verified) | Must verify each strategy before import | DO NOT COPY until verified in writing; use official access only |
| QuantDinger repo | Apache-2.0 | Allowed with attribution + NOTICE | Compatible (if cloned) |
| Market Lab | MIT | Allowed with copyright notice | Compatible; preserve MIT attribution |
| PyneCore strategies | MIT (parent) | Parent MIT does not automatically cover each original Pine publication | Check per-script rights before import |
| PyneCore skills | MIT | Allowed with notice | Compatible |
| Options Strategy Radar | No visible license file | No permission granted | DO NOT COPY source; implement math independently |
| QLib | MIT | Allowed with notice | Compatible |
| TradingAgents | Apache-2.0 | Allowed with notice | Compatible; research only |
| awesome-trading-agents | Directory | N/A | Reference only; verify linked repos individually |
| OpenBar | MIT | Allowed with notice | Compatible |
| Graphify | Apache-2.0 | Allowed with notice | Compatible (optional) |
| Everything Claude Code | MIT per README | Verify | Selective use only |
| Paperclip | MIT | Allowed with notice | Optional |

## Rules enforced in code

- `StrategyRegistry.transition(..., "LICENSE_VERIFIED")` requires a non-empty license field.
- Original source is preserved in `original_source_snapshot` on adaptation; upstream source is never overwritten.

## Status

No third-party code imported, so no redistribution obligation is triggered yet. `THIRD_PARTY_LICENSES.md` to be updated on first import.
