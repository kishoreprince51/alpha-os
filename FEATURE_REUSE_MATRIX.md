# FEATURE_REUSE_MATRIX.md — Alpha OS feature reuse plan

Audit date: 2026-12-18. Columns: Alpha OS feature → existing impl → candidate source → reuse decision.

## Legend

- REUSE: adopt upstream module as-is (submodule or extraction).
- ADAPT: port/modify to Alpha OS conventions.
- BUILD: implement independently (no suitable upstream).
- KEEP: keep existing Alpha OS implementation; do not replace without proof.

## Matrix

| # | Alpha OS feature | Existing implementation | Candidate source | Decision | Notes |
|---|---|---|---|---|---|
| 1 | Strategy API V2 | `engine/alpha/*`, `src/app/api/backtest` | QuantDinger | ADAPT | Compare with existing before replacing; prove gap first. |
| 2 | Indicator framework | `engine/alpha/indicators.py` | QuantDinger, PyneCore | ADAPT | Reuse only if it covers indicators Alpha OS lacks. |
| 3 | Strategy runtime | `engine/alpha/*` | QuantDinger | KEEP/ADAPT | Keep unless QuantDinger runtime is demonstrably better. |
| 4 | Backtesting engine | `engine/alpha/backtest*.py` + `src/lib/backtest/verdict.ts` | QuantDinger | KEEP | Already verified (32/32 verdict tests). Do not replace without proof. |
| 5 | Parameter optimization | partial | QuantDinger | ADAPT | Missing; candidate. |
| 6 | Paper trading | `engine/alpha/paper.py`, `src/app/api/paper/*` | QuantDinger | KEEP/ADAPT | Atomic fills + reconciliation already tested. |
| 7 | Order management | `engine/alpha/orders.py` | QuantDinger | KEEP/ADAPT | Reuse QuantDinger OMS only if it adds capability. |
| 8 | Portfolio management | `engine/alpha/portfolio*.py` | QuantDinger, QLib | KEEP | Already implemented + tested. |
| 9 | Risk controls | `engine/alpha/risk*.py` | QuantDinger | KEEP | Independent risk firewall; must stay independent. |
| 10 | Agent gateway / MCP | `src/app/api/mcp`, `src/lib/market-data/mcp*.ts` | QuantDinger | ADAPT | Reuse gateway patterns; keep Alpha OS auth. |
| 11 | Audit logging | `src/lib/audit.ts`, Prisma AuditLog | QuantDinger | KEEP | Already present. |
| 12 | Monitoring | health endpoint + audit | QuantDinger | ADAPT | Extend with queue metrics (Stage 11). |
| 13 | SMC (BOS/CHoCH/OB/FVG/sweeps) | absent | Market Lab | BUILD/ADAPT | New capability; implement with attribution. |
| 14 | Sector strength | partial | Market Lab | ADAPT | |
| 15 | Fundamental scoring | partial | Market Lab | ADAPT | |
| 16 | Research notes/radar | partial | Market Lab | ADAPT | |
| 17 | Swing strategies/backtesting | partial | Market Lab | ADAPT | |
| 18 | Provider architecture | `src/lib/market-data/*` adapters | OpenBB | ADAPT | Build India providers independently. |
| 19 | Data normalization | `src/lib/market-data/normalise.ts` | OpenBB | ADAPT | Compare; keep if equivalent. |
| 20 | REST services / MCP / research interfaces | `src/app/api/*`, `src/app/api/mcp` | OpenBB | KEEP | Already present. |
| 21 | Financial datasets / economic indicators | partial (EconomicEvent) | OpenBB | ADAPT | |
| 22 | Data processing / feature engineering | partial | QLib | ADAPT | Isolate heavy workloads. |
| 23 | Alpha research / factor discovery | `engine/alpha/factors.py` | QLib | ADAPT | |
| 24 | Model training / evaluation | `engine/alpha/learning/*` | QLib | KEEP/ADAPT | ML pipeline already demonstrated. |
| 25 | Portfolio research | `engine/alpha/portfolio*.py` | QLib | KEEP | |
| 26 | Risk modeling | `engine/alpha/risk*.py` | QLib | KEEP | Independent; QLib models must not place orders. |
| 27 | Experiment tracking | ModelRun rows | QLib | ADAPT | |
| 28 | Equity/macro/quant research agents | agent office + TradingAgents | TradingAgents | ADAPT | Research subsystem only. |
| 29 | Research planning / analyst discussions | committee pipeline | TradingAgents | KEEP/ADAPT | |
| 30 | Source-backed reports | reports/ | TradingAgents | ADAPT | |
| 31 | Chart rendering / multi-chart | lightweight-charts in UI | OpenBar | ADAPT | No competing chart frontend. |
| 32 | Technical indicators (chart) | `engine/alpha/indicators.py` | OpenBar | ADAPT | |
| 33 | Drawing tools / bar replay / screeners / alerts | partial | OpenBar | ADAPT | |
| 34 | Pine-style Python strategies | absent | PyneCore | BUILD/ADAPT | New capability. |
| 35 | Monte Carlo testing | partial (robustness.py) | PyneCore | ADAPT | |
| 36 | Broker emulation | absent | PyneCore | BUILD/ADAPT | |
| 37 | Multi-timeframe processing | partial | PyneCore | ADAPT | |
| 38 | Repo knowledge graphs / context retrieval | absent | Graphify | BUILD (optional) | Only if materially helps. |
| 39 | Coding workflows / skills / TDD / review / security | existing skills + docs | Everything Claude Code | ADAPT (selective) | Select relevant skills only. |
| 40 | Agent hierarchy / task delegation / budgets / approvals | agent office + scheduler | Paperclip | EVALUATE | Integrate only if current orchestration lacks these. |
| 41 | Indian market data engine | `src/lib/market-data/*` adapters | BUILD | BUILD | Replaceable adapters; honest labels; no free live promises. |
| 42 | Options quantitative engine | TS + Python greeks | BUILD (validated) | BUILD | Black-Scholes, Greeks, IV, PCR, OI, max pain, expected move, multi-leg, payoff. |
| 43 | Indian broker adapter | absent | BUILD | BUILD | Abstract interface; configurable broker. |
| 44 | Risk engine (deterministic) | `engine/alpha/risk*.py` | KEEP | KEEP | Must stay independent of LLMs. |
| 45 | Paper trading execution | existing | KEEP/ADAPT | KEEP | Default mode. |
| 46 | Telegram reporting/control | `src/app/api/telegram/*` | KEEP | KEEP | Preserve existing. |
| 47 | AI model routing (Ollama etc.) | `src/lib/llm.ts`, `src/lib/engine.ts` | KEEP | KEEP | Zero-budget default. |
| 48 | Skills/knowledge management | `src/lib/skills/*`, `docs/*` | KEEP/ADAPT | KEEP | Existing system works. |

## Reuse rules

- Do not replace a working Alpha OS component unless a reference module is proven better by tests.
- Preserve upstream history (submodules) when ongoing maintenance benefits; otherwise selective extraction.
- Every imported module must pass license audit and be recorded in THIRD_PARTY_LICENSES.md.
- Live trading stays disabled; broker adapter is abstract and configurable.
- Models (QLib, TradingAgents) are research subsystems and must not place orders.
