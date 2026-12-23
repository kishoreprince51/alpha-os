# EXTERNAL PROJECT RESEARCH — Project Alpha OS

**Date:** 2026-11-29 · **Method:** live web verification of each repository's licence, activity and feature surface (release notes, docs sites, PyPI metadata, papers) — not README-only. Where a licence could not be fully confirmed from fetched evidence, it is marked "verify at integration" instead of asserted.

## 1. microsoft/RD-Agent — MIT, very active (12k+ stars)

- **What it is:** automated R&D loop — hypothesis → code generation → experiment execution → feedback → refinement. `R&D-Agent(Q)` (arXiv:2505.15155) automates **factor mining and model joint optimisation** for quant finance on top of Qlib; reported up to 2× annualised return vs classical factor libraries with 70% fewer factors.
- **Actual implementation:** LLM agents write factor/model code, run it against Qlib, evaluate, iterate; knowledge accumulation across loops.
- **Advantage for Alpha:** the *workflow pattern* for our Quant Research Factory (§A): hypothesis ledger, experiment runner, feedback loop.
- **Existing Alpha equivalent:** deterministic factor computation + walk-forward in `engine/alpha/quant.py` (tested); committee LLM plumbing in `src/lib/llm.ts`.
- **Remaining gap:** no automated hypothesis→code loop; no IC-driven factor library; no experiment registry.
- **Integration method:** **pattern adoption only** (no dependency): implement `engine/alpha/factors.py` (factor library + IC + OOS + redundancy) and experiment records with seeds/config hashes. Full RD-Agent-style LLM loop = future phase, gated behind owner-approved LLM spend.
- **Licensing risk:** none (MIT). **Tests:** `engine/tests/test_factors.py`.

## 2. microsoft/qlib — MIT (verify LICENSE at integration), active releases

- **What it is:** AI-oriented quant platform: data pipeline, factor/model library, walk-forward, backtest, deployment.
- **Advantage:** proven factor-workflow reference; RD-Agent's execution backend.
- **Alpha equivalent:** our market-data department (provenance/freshness) + `engine/alpha/quant.py`.
- **Gap:** Qlib's data handling is CN-market oriented; integrating the whole platform violates "do not import entire platforms".
- **Integration method:** none (dependency) — reference for factor-evaluation design. **Licensing risk:** none permissive; **Tests:** n/a (no code reuse).

## 3. AI4Finance-Foundation/FinRL-Trading ("FinRL-X") — MIT (foundation default; verify), active, paper arXiv:2603.21330

- **What it is:** weight-centric trading infrastructure: the **target portfolio weight vector is the sole interface** between strategy and execution: `w = R(T(A(S(X≤t))))` (selection → allocation → timing → risk overlay), identical through backtest and live.
- **Advantage:** exactly the interface our Portfolio Construction Engine (§B) needs; allocation methods (equal-weight, mean-variance, min-variance, DRL) are swappable under one contract.
- **Alpha equivalent:** paper trading + risk engine exist; **no allocation engine** (biggest required gap — PORTFOLIO_MANAGER scored lowest).
- **Integration method:** **interface adoption** (pure design, MIT-compatible): `engine/alpha/portfolio.py` implements allocators returning a `{symbol: weight}` contract with a risk-constraint overlay; rebalancing simulation over our own bars; outputs must pass `risk.evaluate_trade` limits.
- **Licensing risk:** none (MIT). **Tests:** `engine/tests/test_portfolio.py`.

## 4. nautechsystems/nautilus_trader — LGPL-3.0 (policy page; verify), very active

- **What it is:** Rust-native, deterministic event-driven engine for backtest/live parity.
- **Advantage:** event-replay architecture reference (§C); deterministic fill semantics.
- **Alpha equivalent:** `engine/alpha/backtest.py` (signal on close t → fill at open t+1, date-aware charges, spread slippage) and paper-order lifecycle (partial fills, trailing stops) in TS.
- **Gap:** order-book replay impossible for us — **no authorised depth data exists; scraping is forbidden** (honest UNAVAILABLE is enforced and tested).
- **Integration method:** none (platform-scale, LGPL entanglement, Rust core). Adopt concepts: determinism seeds (already used), fill-model configuration.
- **Licensing risk:** LGPL adds distribution obligations we do not want. **Tests:** look-ahead determinism test added in `test_robustness.py`.

## 5. openbq-org/OpenBB — Apache-2.0 (transition from AGPL-3.0 verified in release notes; re-verify at integration)

- **What it is:** open data platform/router with typed provider interfaces (§G reference).
- **Integration method:** reference only — our Universal Market-Data MCP already provides the controlled typed gateway (16 read-only tools, provenance, owner-guarded). **Licensing risk:** low if Apache-2.0 confirmed, but embedding the platform is out of scope.

## 6. TauricResearch/TradingAgents — Apache-2.0 (repo verified), active

- **What it is:** multi-agent LLM trading firm (analyst/researcher/trader/risk roles, debate, reflection) — conceptually our committee.
- **Alpha equivalent:** 6 deterministic analysts + LLM bull/bear debate + red-team veto + binding risk gate (tested) — our design is *stricter* (deterministic gate an LLM cannot override).
- **Integration method:** none — conceptual cross-check only. **Licensing risk:** none.

## 7. AI4Finance-Foundation/FinRobot — MIT (PyPI verified), active

- **What it is:** agent platform for financial applications (market forecasting, document analysis agents).
- **Advantage:** document-analysis agent patterns (§F financial research intelligence).
- **Integration method:** reference for our future filings/earnings ingestion; no dependency. **Licensing risk:** none.

## 8. QuantConnect/Lean — Apache-2.0 (LICENSE verified), very active

- **What it is:** full C#/Python algorithmic engine (backtest + live, options, multi-asset).
- **Integration method:** none — platform-scale, .NET runtime, cloud-coupled features. **Licensing risk:** none permissive, but operational weight is prohibitive for a single-operator SQLite app.

## 9. polakowo/vectorbt — Apache-2.0 WITH Commons Clause (verified), active

- **What it is:** vectorised backtesting/parameter sweeps (thousands of runs).
- **Advantage:** hyperparameter sweeps for §E at speed.
- **Integration method:** **REVIEW** — Commons Clause forbids selling it as a service; internal single-operator research use is permissible, but we prefer zero-new-dependency: our parameter-sensitivity/robustness utilities are implemented in-house (`engine/alpha/robustness.py`) and vectorbt stays an approved-for-evaluation option if sweep volume ever justifies it.
- **Licensing risk:** Commons Clause (no-service clause) — record before any SaaS-adjacent use.

## 10. freqtrade/freqtrade — GPL-3.0 (verify at integration), very active

- **What it is:** crypto trading bot (Telegram/UI, hyperopt, backtesting).
- **Relevance:** hyperopt pattern (§E) and Telegram control patterns — we already have both (in-house; owner-authorised).
- **Integration method:** **DENIED** — GPL-3.0 + crypto-exchange focus (out of scope for NSE/BSE equities).

## Summary decision table

| # | Project | Licence | Verdict |
|---|---|---|---|
| 1 | RD-Agent | MIT | pattern-adopt (factor lab + experiment loop) |
| 2 | Qlib | MIT (verify) | reference only |
| 3 | FinRL-X | MIT (verify) | **interface-adopt (weight-centric portfolio)** |
| 4 | NautilusTrader | LGPL-3.0 (verify) | not recommended |
| 5 | OpenBB | Apache-2.0 (transition; verify) | reference (MCP gateway) |
| 6 | TradingAgents | Apache-2.0 | reference (committee) |
| 7 | FinRobot | MIT | reference (doc agents) |
| 8 | LEAN | Apache-2.0 | not recommended (weight) |
| 9 | vectorbt | Apache-2.0 + Commons Clause | review (future sweeps) |
| 10 | Freqtrade | GPL-3.0 (verify) | denied (licence + crypto scope) |

Zero code was copied; two design patterns (weight interface, R&D loop) and one explicit no-go set are the outcomes. Live trading remains disabled throughout.
