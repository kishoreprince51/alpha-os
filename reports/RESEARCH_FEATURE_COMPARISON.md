# RESEARCH FEATURE COMPARISON — requested capabilities (§A–§H) vs platforms vs Project Alpha

**Date:** 2026-11-29. Statuses: ✅ implemented & tested in Alpha this pass · 🟡 partial (code exists, narrower than requested) · ⛔ blocked/pending (external dependency or future phase).

| Capability | RD-Agent / Qlib | FinRL-X | Nautilus | LEAN | vectorbt | Freqtrade | **Project Alpha (this pass)** |
|---|---|---|---|---|---|---|---|
| **A. Quant Research Factory** | ✅ core feature | 🟡 ML strategies | — | 🟡 | 🟡 sweeps | 🟡 hyperopt | **🟡→✅ factor lab: 10 built-in factors, IC vs forward returns, OOS split, redundancy clustering (|ρ|>0.8), versioned experiment records (seed+config-hash+version), markdown research report — `engine/alpha/factors.py`, tested. LLM hypothesis loop = future phase (owner-gated spend)** |
| **B. Portfolio Construction** | 🟡 | ✅ weight-centric | 🟡 | ✅ | 🟡 | — | **✅ weight interface + equal/min-var/mean-var/risk-parity/inverse-vol allocators, correlation analysis, rebalancing simulation w/ turnover costs, risk-constraint overlay honouring `maxSingleStockPct` — `engine/alpha/portfolio.py`, tested; all outputs risk-engine compatible** |
| **C. Execution Simulator** | — | 🟡 | ✅ best-in-class | ✅ | 🟡 | ✅ crypto | **🟡 existing: signal t→fill t+1, spread slippage, date-aware charges, partial fills + trailing stops in paper TS. Order-book/depth replay ⛔ blocked: no authorised depth data (scraping forbidden); latency modelling planned** |
| **D. Experiment/Model Registry** | ✅ | 🟡 | 🟡 | ✅ cloud | 🟡 | 🟡 | **🟡 experiment records embedded in factor-lab output (seed, config hash, code commit, version, metrics) + existing `ModelRun`/`BacktestRun`/`StrategyRecord` tables; champion–challenger comparison = next phase** |
| **E. Robustness Lab** | 🟡 | 🟡 | 🟡 | ✅ | ✅ sweeps | ✅ hyperopt | **✅ Monte-Carlo trade reshuffling (drawdown distribution), bootstrap resampling, parameter sensitivity (dispersion report), walk-forward (already tested), look-ahead guard test proving signal-t/fill-t+1 causality; hyperparameter optimisation loop = next phase** |
| **F. Financial Research Intelligence** | — | 🟡 sentiment | — | 🟡 | — | — | **⛔ planned: structured ingestion of filings/earnings/RBI/SEBI with page citations — needs data sources (licence-gated); FinRobot referenced for agent design. Facts/interpretation separation is already enforced app-wide (evidence vs LLM narrative labels)** |
| **G. Agent Tool Gateway** | — | — | — | — | — | 🟡 MCP | **🟡 Universal Market-Data MCP exists (16 read-only tools, provenance, owner/session auth, audit). Role-scoped tool permissions = next phase; OpenBB provider-interface pattern adopted conceptually** |
| **H. Indian market-data expansion** | — | — | — | — | — | — | **🟡 TejHQ adapter implemented (research-EOD class, tested); Jugaad Data = licence-unverified REVIEW; corporate actions via yfinance = approved for evaluation. Zero-cost objective preserved (MOCK dataset + UNOFFICIAL Yahoo)** |

## Roster note (verified against `src/lib/office/roster.ts`)

The addendum says "19 departments and 51 employee organization where verified" — the **verified** roster is **19 departments and 57 employees**; all 57 are preserved, no duplicates created, capabilities assigned to existing roles (PORTFOLIO_MANAGER → portfolio engine; QUANT_ANALYST/MODEL_DRIFT_ANALYST → factor lab; BACKTEST_ENGINEER/WALK_FORWARD_ANALYST → robustness lab).

## What was NOT done (honesty block)

- No external platform imported; zero new runtime dependencies added.
- No LLM-driven hypothesis loop (would spend owner LLM budget without an explicit approval flow — future phase).
- No order-book/depth simulation (data does not exist and must not be scraped).
- No real-money anything; every output path still terminates at the deterministic risk gate and paper execution.
