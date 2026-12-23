# INTEGRATION_MATRIX.md

Audit date: 2026-12-18. QuantDinger ↔ Alpha OS.

| Capability | QuantDinger | Alpha OS | Decision | Status |
|---|---|---|---|---|
| Strategy library (205) | `library/strategies` | `strategy_registry.py` | Adapt: parse and register with provenance; do not copy over HTML | IMPLEMENTED adapter + tests |
| Indicator library (444) | `library/indicators` | `alpha_indicator_intelligence` | Reuse (chart-only, separate from strategies) | Adapter parses; native catalog validated; import pending staging |
| Strategy API V2 runtime | `services/strategy_v2` | `engine/alpha` | Reuse as isolated Python runtime/sidecar; expose adapters | NOT YET RUN (deps/sidecar) |
| Factor Lab | `services/factors`, `strategy_v2/factor_*` | `engine/alpha/factors.py`, Strategy Intelligence | Reuse upstream, connect output via API | NOT YET INTEGRATED |
| Strategy Evolution | `services/strategy_evolution` | `experiments.py`, `robustness.py` | Reuse upstream where better; no duplicate engine | NOT YET INTEGRATED |
| Backtesting | `services/backtest` | `engine/alpha/backtest.py` | Keep Alpha OS verified engine for India; adapt QD results if used | KEEP ALPHA OS |
| MCP server (80 tools) | `mcp_server` (quantdinger-mcp 0.9.2) | `engine/alpha/mcp_registry.py` | Controlled connector, READ-only default, TRADE disabled | REGISTRY IMPLEMENTED; live connect pending |
| CLI | `cli/` | — | Optional tooling | NOT INTEGRATED |
| Frontend | QuantDinger-Vue (separate repo) | Next.js UI | Reuse Alpha OS UI; no second dashboard | DECISION: KEEP ALPHA OS UI |
| Database | QD own migrations | Prisma/SQLite 85 models | Map via adapters; no schema merge now | NOT MIGRATED |
| Indian markets | ABSENT | `india_market.py` + paper.charges | Build India layer in Alpha OS; never assume QD support | IMPLEMENTED (calendar/session/contracts/cost reuse) |
| Auth | QD auth/tokens | Existing Alpha OS owner auth | Keep Alpha OS auth | DECISION: KEEP |
| Agents | QD copilot/agent gateway | Alpha OS agent office | Preserve Alpha OS orchestration; add QD tools through MCP/adapters | NOT YET WIRED |
| Live trading | QD supports brokers | Disabled by design | Remain disabled | DISABLED |

## Rules applied

- Do not duplicate a working engine. Alpha OS keeps its verified risk/paper/backtest; QuantDinger is the source for library/factor/evolution/MCP.
- Upstream files stay in `vendor/quantdinger` untouched.
- Every imported strategy carries source URL, commit SHA, license, original market and an adaptation flag.
