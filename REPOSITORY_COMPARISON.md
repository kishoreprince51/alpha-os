# REPOSITORY_COMPARISON.md — Alpha OS reference repositories

Audit date: 2026-12-18. Status legend: NOT CLONED = not present on disk; NOT INTEGRATED = no code imported.

## Summary

None of the 10 reference repositories are cloned or integrated. Directories `vendor/`, `research/`, `integrations/`, `tooling/` do not exist. Alpha OS already ships its own implementations for backtesting, paper trading, risk, options greeks, market data, ML and agents. Integration must be selective module extraction, not full clones, to avoid duplicate engines.

## Comparison table

| # | Repository | Canonical URL | Default branch | Latest release | License | Windows | Integration path | Integration status | Reuse plan |
|---|---|---|---|---|---|---|---|---|---|
| 1 | QuantDinger | OpenByteInc/QuantDinger | main | v7.0.5 | Apache-2.0 | Yes (Docker/WSL2) | vendor/quantdinger | NOT CLONED | Selective: strategy API V2, indicator framework, runtime, backtest, paper trading, OMS, risk, agent gateway, MCP, audit/monitoring. Keep upstream history via submodule if used. |
| 2 | Market Lab | heysanjeevv/market-lab | main | none verified | MIT | Yes (README steps) | research/market_lab | NOT CLONED | SMC (BOS, CHoCH, order blocks, FVG, liquidity sweeps), sector strength, fundamental scoring, swing backtesting. Inspect data-collector usage terms; NSE data is not automatically licensed. |
| 3 | OpenBB | OpenBB-finance/OpenBB (and openbq-org/OpenBB, distinct) | develop | v4.7.0 (finance) / OpenBB V5 (bq) | Apache-2.0 current files; V4 Python packages AGPL-3.0 | Yes (desktop builds) | integrations/openbb | NOT CLONED | Provider architecture, data normalization, REST/MCP, research interfaces. Build India providers independently. Verify version-specific license. |
| 4 | QLib | microsoft/qlib | main | v0.9.8 | MIT | Supported (Linux recommended) | research/qlib | NOT CLONED | Data processing, feature engineering, alpha research, model training/evaluation, portfolio research, experiment tracking. Isolate heavy workloads; models must not place live orders. |
| 5 | TradingAgents | TauricResearch/TradingAgents | main | v1.0.3 | Apache-2.0 | No native Windows release verified | integrations/trading_agents | NOT CLONED | Equity/macro/quant research, risk analysis, research planning, source-backed reports. Research subsystem only, not execution authority. |
| 6 | OpenBar (Candle) | margbug01/OpenBar | main | v0.19.0 | MIT | Yes (Win 10/11) | research/openbar | NOT CLONED | Chart rendering, multi-chart, indicators, drawing tools, bar replay, screeners, alerts. Reuse compatible licensed components only; no competing chart frontend. |
| 7 | PyneCore strategies | theonetrade/pynecore-strategies | main | none verified | MIT | Not stated | research/pynecore_strategies | NOT CLONED | Pine-style Python strategies, indicator dev, backtesting, Monte Carlo, broker emulation, multi-timeframe. Inspect per-strategy license. |
| 8 | PyneCore skills | theonetrade/pynecore-skills | main | none verified | MIT | Not verified (shell install) | tooling/pynecore_skills | NOT CLONED | Skills for strategy porting. |
| 9 | Graphify | Graphify-Labs/graphify | v8 | v0.9.130 | Apache-2.0 | Yes | tooling/graphify | NOT CLONED | Repo knowledge graphs, dependency mapping, agent context retrieval. Use only if it materially helps maintenance. |
| 10 | Everything Claude Code | WorldFlowAI/everything-claude-code | main | none verified | MIT (README; GitHub metadata none) | Yes | tooling/everything_claude_code | NOT CLONED | Select relevant skills/tooling only; do not install whole repo. |
| 11 | Paperclip (optional) | paperclipai/paperclip | master | v2026.1214.0 | MIT | Partial/limited | tooling/paperclip | NOT CLONED | Agent hierarchy, task delegation, budgets, approvals, monitoring. Integrate only if current orchestration cannot provide these. |

## OpenBB canonical-repo note

Two distinct repositories exist: `OpenBB-finance/OpenBB` and `openbq-org/OpenBB`. They are not alternate URLs for the same repo. OpenBQ is described as an independent steward of the technology. License note: current files Apache-2.0, but V4 Python packages remain AGPL-3.0-only. Verify version-specific license before integration.

## Integration complexity and risk

- QuantDinger: medium-high (large, has its own broker assumptions; must not hardcode Indian exchange assumptions).
- OpenBB: medium (provider architecture; India providers built independently).
- QLib: high (resource-heavy; isolate; no live orders from models).
- TradingAgents: medium (research subsystem only).
- OpenBar: medium (charting; no competing frontend).
- PyneCore: low-medium (strategy portability; per-strategy licenses).
- Graphify/Everything Claude Code: low (tooling only).
- Paperclip: optional (evaluate against existing orchestration).

## Dependencies and licensing actions required

- Run license audit per module before any import.
- Preserve upstream history (submodules) where ongoing maintenance is beneficial.
- Otherwise use selective module extraction.
- Record third-party licenses in THIRD_PARTY_LICENSES.md (to be created on first import).

## Decision

No external repository is integrated today. All 10 remain candidate sources. Integration order per IMPLEMENTATION_ROADMAP.md: QuantDinger (Phase 2) → Market Lab (Phase 3) → OpenBB (Phase 3) → QLib (Phase 6) → TradingAgents (Phase 7) → others as needed.
