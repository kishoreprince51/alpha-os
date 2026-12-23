# GITHUB_RESEARCH.md — Open-Source Due Diligence for Project Alpha

**Project:** Alpha — AI Investment Committee (multi-agent trading research & advisory platform for NSE/BSE)
**Compiled:** 2026-11-11
**Method:** GitHub repo pages, README/LICENSE/pyproject sources, commit/release Atom feeds, shields.io metadata were fetched directly. Where a fact could not be verified from a fetched page it is marked "not visible". Star counts are as displayed on the fetched date and are indicative only.

> **Ground rule (from the project brief):** no repository is copied wholesale. We reuse *patterns* and, where licenses are compatible and code is small, *components*. License obligations are preserved. The architecture of Project Alpha is original and modular.

---

## 1. Decision Matrix

| Repository | License | Maintenance (as seen 2026-11) | India/NSE support | Decision for Project Alpha |
|---|---|---|---|---|
| TauricResearch/**TradingAgents** | Apache-2.0 | ACTIVE (release v0.7.1, 2026-10-27) | Yahoo `.NS/.BO` tickers only | **ADAPT-PATTERN** — debate→judge→risk-gate graph, reflection/settlement memory, point-in-time data discipline, two-tier model routing |
| AI4Finance-Foundation/**FinRobot** | Apache-2.0 (+NOTICE/trademark) | ACTIVE (bursty; 2026-10-24) | None visible | **ADAPT-PATTERN** — "LLM narrates, code computes, audits verify" gate; provider health/failover; markdown skill playbooks |
| AI4Finance-Foundation/**FinRL** | MIT | ACTIVE but maintenance-mode | Not visible | **INSPIRATION-ONLY** — turbulence circuit-breaker, cost-modeled env, benchmark discipline |
| QuantConnect/**Lean** | Apache-2.0 | ACTIVE (pushed 2026-11-10) | Not visible | **ADAPT-PATTERN** — plug-in seams (data/brokerage/fill/risk), PaperBrokerage pattern, framework model separation |
| microsoft/**qlib** | MIT | ACTIVE (v0.9.8, 2026-10-08) | China/US only | **ADAPT-PATTERN** — declarative research workflow + artifact recorder, factor-zoo organization, rolling retraining |
| polakowo/**vectorbt** | Apache-2.0 **with Commons Clause** | ACTIVE (v1.2.0, 2026-10-19) | Data-agnostic | **ADAPT-PATTERN ONLY — no code vendoring** (Commons Clause forbids selling derivatives of it; incompatible with a fee-based product) |
| OpenBB (openbq-org) | Apache-2.0 | ACTIVE (pushed 2026-11-10) | Providers external | **ADAPT-PATTERN** — provider/extension abstraction, one backend many surfaces (REST/MCP) |
| freqtrade | **GPL-3.0** | ACTIVE (2026.10, 2026-10-30) | Crypto only | **ADAPT-PATTERN ONLY — zero code reuse** (strong copyleft); dry-run parity, SQLite persistence patterns |

---

## 2. Detailed Reviews

### 2.1 TradingAgents (TauricResearch)

- **URL:** https://github.com/TauricResearch/TradingAgents
- **Purpose:** Multi-agent LLM trading framework that mirrors a real trading firm: analyst team → bull/bear researcher debate → research manager → trader → risk debate → portfolio manager. Explicitly a research scaffold (arXiv 2412.20138), not a strategy product.
- **Architecture:** Built on **LangGraph** (`langgraph>=1.2.12`). Deterministic instrument resolution → parallel analysts (fundamentals/sentiment/news/technical) with capped tool rounds → bull/bear structured debate judged by Research Manager (`max_debate_rounds`) → Trader → risk debate (`max_risk_discuss_rounds`) → Portfolio Manager approve/reject. Modules observed: `graph/` (TradingAgentsGraph, propagation, conditional_logic, checkpointer), `agents/`, `dataflows/` (router/config), `llm_clients/` (quick/deep tier clients), `memory/` (memory log, settlement, reflection), `backtest.py`, `portfolio.py`, pytest suite, Docker Compose.
- **Important features:**
  - Two-tier model routing (`quick_think_llm` for analysts/debaters, `deep_think_llm` for managers; per-tier providers).
  - Configurable debate/tool/risk rounds.
  - **Decision memory with automatic settlement**: every decision later scored against realized return/alpha vs regional benchmark; a Reflector generates lessons injected into future runs.
  - Opt-in LangGraph checkpoint resume (per-ticker SQLite); config-signature run isolation.
  - Grid backtesting over tickers × dates, resumable by `run_id`.
  - **Point-in-time data contract**: statements served "as filed"; historical data withheld (with reason) when its public date is unknown.
- **Technology stack:** Python ≥3.11, LangGraph + LangChain provider libs, yfinance, pandas, stockstats, typer/rich CLI, pytest + ruff, Docker. Providers: OpenAI, Anthropic, Google, DeepSeek, Qwen, GLM/Zhipu, Ollama, Azure, any OpenAI-compatible endpoint.
- **License:** **Apache-2.0** (LICENSE fetched). No commercial restriction; includes patent grant.
- **Maintenance status:** **ACTIVE** — last commit 2026-11-04; releases v0.7.1 (2026-10-27), v0.7.0/v0.6.0 (2026-10-16), v0.5.2 (2026-09-29). ~121.9k stars (page payload).
- **Strengths:** Best-in-class engineering hygiene in this genre; obsessive point-in-time correctness; reflection/settlement memory loop; provider-agnostic two-tier LLM layer; honest reproducibility docs; `.NS/.BO` tickers already supported via Yahoo.
- **Limitations:** Fundamentals are SEC-EDGAR-centric — Indian fundamentals fall through to Yahoo and are withheld on historical runs (weak NSE fundamentals support). Output is a decision signal into a *simulated* exchange — no broker integration. Non-determinism of LLM runs is inherent (documented). Monolithic Python CLI/package — cannot be embedded in a Next.js app; would have to run beside our engine.
- **Features worth adapting for Project Alpha:**
  1. Structured bull/bear debate with a judge, plus a **separate risk debate gating approval** — direct template for our committee graph.
  2. **Prediction settlement + reflection memory** — we adapt this into the Agent Performance Leaderboard (Feature 1): every agent prediction is settled against actual outcomes and weights/lessons update transparently.
  3. Point-in-time/withhold-with-reason data discipline → our DATA UNAVAILABLE / stale-data gates.
  4. Two-tier LLM routing → our cost control (cheap calls for debate text, stronger model for the master decision).
- **Security / compliance concerns:** Requires many API keys (handled via `.env`; Docker excludes `.env` — good). SEC EDGAR needs identifying User-Agent. Social ingestion (Reddit/StockTwits) carries platform-ToS risk. Optional update-check phone-home exists (`TRADINGAGENTS_NO_UPDATE_CHECK=1` to disable). Explicit research-only disclaimer — good precedent.
- **Integration decision:** **ADAPT-PATTERN.** The debate→judge→risk-gate graph, settlement/reflection memory and two-tier routing map 1:1 onto our LangGraph-style orchestration, but the US-vendor-centric data layer and monolithic package mean we port *mechanisms*, not code, into our own orchestration (TypeScript state machine + Python compute kernel) and Indian data stack.

### 2.2 FinRobot (AI4Finance-Foundation)

- **URL:** https://github.com/AI4Finance-Foundation/FinRobot
- **Purpose:** Agentic AI framework for financial decision intelligence (whitepaper arXiv 2405.14767). Repo now contains three generations: V0 `finrobot_autogen/` (educational), V1 `finrobot_equity/` (report generator), V2 `finrobot_desktop/` (PydanticAI equity-research workstation; commercial "FinRobot Pro" above it).
- **Architecture (V2):** Lead Agent orchestrates 5 pipeline agents (data → analysis → modeling → synthesis → report) + 3 debate agents (bull ↔ bear → judge); 7 typed pipelines with per-step validators/retry; **32 deterministic pure-Python compute operators + 6 audit operators**; 7 data providers behind one interface with health tracking + failover; SQLite artifact store with an "output contract gate". Declared principle: *"Numbers are code-calculated. Narratives are LLM-assisted. Every output is provenance-tracked."*
- **Important features:**
  - **Audit operators** that verify LLM narrative against computed numbers and block/flag drift before a report ships (`narrative_divergence`, `narrative_numeric_grounding`, `currency_caliber`, …).
  - Valuation triangulation that **withholds a point target when methods diverge** and ships only a range with stated assumptions.
  - Agent behavior as **markdown instruction files**; 56 analyst skills as markdown playbooks.
  - Provider health states (always-on/saved/optional/cooling-down) with payload validation before compute.
- **Technology stack:** Python ≥3.11, pydantic-ai, FastAPI+uvicorn, aiosqlite, yfinance, edgartools; pytest + hypothesis + strict mypy + ruff; React 19/Vite + Tauri desktop; CI on Python 3.11/3.12 + Node 22/24.
- **License:** **Apache-2.0 + NOTICE**: "FinRobot"/"AI4Finance" are trademarks; derivative products must comply with their trademark policy. Code reuse is free; the brand is not.
- **Maintenance status:** **ACTIVE (bursty)** — last commit 2026-10-24; releases v0.1.0 (2026-07-13), v1.0.0 (2026-03-20). ~8.4k stars.
- **Strengths:** Strongest conceptual fit for a compliance-first platform: strict deterministic-compute vs LLM-narration separation, machine-checkable provenance, audit gate, typed pipelines, excellent test culture, FastAPI/Pydantic backend resembling our engine.
- **Limitations:** Three codebases in one repo; V0 has stale pinned deps and is explicitly not production; V2 desktop release is macOS-only; product-shaped (heavy to reuse); US-centric data (SEC EDGAR, FMP); no NSE/BSE support visible.
- **Features worth adapting for Project Alpha:**
  1. **"LLM narrates, code computes, audits verify"** — we implement a grounded-evidence audit before any recommendation is released (numbers/symbols cited by the LLM must exist in the evidence set supplied to it).
  2. Withhold point estimates when methods diverge → our HOLD/NO_TRADE bias when evidence conflicts.
  3. Provider health tracking + failover → our Data Provider Status page and freshness monitor.
  4. Markdown playbooks → our agent prompt/instruction files.
- **Security / compliance concerns:** Keys stored in JSON/config files (weaker than env-only); **local web-mode API explicitly unauthenticated** (must not be exposed); unsigned macOS app caveat; FMP is a paid API; V0 uses Reddit/Twitter credentials (ToS risk). Explicit "not financial advice" disclaimer.
- **Integration decision:** **ADAPT-PATTERN.** Its deterministic-compute + audit-gate + provenance architecture is exactly what our compliance-first design needs; we cherry-pick patterns (audit operators, failover data layer, skill files) rather than reuse the multi-generation codebase.

### 2.3 FinRL (AI4Finance-Foundation)

- **URL:** https://github.com/AI4Finance-Foundation/FinRL
- **Purpose:** The original deep-RL-for-trading framework (arXiv 2011.09607): Gym-style market environments + DRL agents in train-test-trade pipeline. README now positions it as the legacy stage; production work moved to FinRL-X/FinRL-Meta.
- **Architecture:** Three layers — Market Environments / DRL Agents / Applications. `finrl/agents/{stablebaseline3, elegantrl, rllib}`, `finrl/meta/` (data processors, trading envs), applications; environment state = cash+prices+holdings(+indicators), `hmax` per-asset trade cap, buy/sell cost percentages, **turbulence threshold that liquidates in stressed regimes**, reward = ΔNAV × `reward_scaling`.
- **Important features:** Broad vendor table (Yahoo, Alpaca, Binance/CCXT, WRDS, EOD, QC, Chinese sources); stockstats indicators + VIX + turbulence index; multi-backend agents (SB3/ElegantRL/RLlib); backtest with Sharpe + MVO + index baselines; unit tests folder.
- **Technology stack:** Python, stable-baselines3/sb3-contrib, ElegantRL, Ray, gymnasium, pandas/numpy/sklearn, alpaca-py, ccxt, yfinance, TA-Lib, stockstats, pyfolio-reloaded. **No LLM layer.**
- **License:** **MIT** (© 2024 AI4Finance Foundation). Trademark notice: FinRL® name/logo not covered by the license.
- **Maintenance status:** **ACTIVE but maintenance mode** — last commit 2026-10-25; v0.3.8 (2026-03-20) first release since 2023; **287 open issues**; strategic investment visibly moved to FinRL-X.
- **Strengths:** Canonical DRL reference; clean readable environment design (cost modeling, turbulence circuit-breaker, reward scaling); wide data adapters; simple train/test/trade loop good for baselines.
- **Limitations:** Self-described coupled monolith; huge unvetted issue backlog; no LLM/agent layer; heavy ML infra irrelevant to our platform; no NSE/BSE source visible; stale metadata (`python_requires>=3.7`).
- **Features worth adapting for Project Alpha:**
  1. **Turbulence-index circuit breaker** — an India-adapted deterministic halt rule using India VIX levels; a clean, auditable risk rule.
  2. Reward/cost environment design (ΔNAV with explicit cost percentages and position caps) as a template for our paper-trading simulator.
  3. **Benchmark discipline**: always evaluate any strategy against a market index baseline over identical windows.
- **Security / compliance concerns:** Alpaca placeholder constants inside `config.py` — an anti-pattern we explicitly reject (secrets live in env only). Selenium/webdriver dependencies imply scraping paths. Academic-only disclaimer.
- **Integration decision:** **INSPIRATION-ONLY.** Nothing belongs in an LLM multi-agent platform, but the turbulence circuit-breaker (adapted to India VIX), cost modeling, and index-baseline discipline are ported conceptually into our deterministic risk engine.

### 2.4 QuantConnect Lean

- **URL:** https://github.com/QuantConnect/Lean
- **Purpose:** Event-driven, professional-caliber algorithmic trading engine (C#/.NET) for backtesting and live trading, with pluggable models at every seam.
- **Architecture:** Event-driven engine with modular plug-in points: `Engine`, `AlgorithmFactory`, `Brokerages` (base classes + `Backtesting` + `Paper` — built-in `PaperBrokerage`), `Data`, `Indicators`, `Common`, `Api`, `Report`, `Research`, `ToolBox`, `Optimizer`; `Algorithm.Framework` separates **Alphas / Execution / Portfolio / Risk / Selection** models. `lean` CLI: project-create, research (local Jupyter), backtest, optimize, live.
- **Important features:** Event-driven backtest + live loop; pluggable data feed/brokerage/fill/slippage/buying-power/risk models; built-in paper brokerage; parameter optimization stage; regression-test + benchmark tooling.
- **Technology stack:** C#/.NET; Python for user algorithms; Docker (incl. Jupyter image); GitHub Actions CI.
- **License:** **Apache-2.0**.
- **Maintenance status:** **ACTIVE** — pushed 2026-11-10, CI badges live. Note: the GitHub "latest release" redirect resolves to v2.4.0.1 (2017) — current builds are not published as GitHub releases, which makes release-based versioning awkward. ~22.5k stars.
- **Strengths:** Most mature event-driven architecture of the group; strict strategy/engine separation; paper brokerage in the OSS core; reproducible Docker research/backtests; regression-test discipline.
- **Limitations:** C#/.NET runtime is foreign to our Python engine (Python support is for user algorithms, not embedding); stale releases page; **India/NSE support not visible** in the fetched README/brokerage tree.
- **Features worth adapting for Project Alpha:** (1) plug-in seam taxonomy (data feed → brokerage → fill/slippage/buying-power → risk) as the interface spec of our engine; (2) Alphas/Execution/Portfolio/Risk/Selection separation as the boundary between agent opinion and deterministic engine; (3) PaperBrokerage pattern; (4) CLI ergonomics for backtest/optimize; (5) regression tests that diff backtest outputs.
- **Security / compliance concerns:** Executes user-supplied algorithm code in-process — sandboxing mandatory if we ever accept agent-generated strategies; outbound connectivity to QuantConnect services is config-dependent.
- **Integration decision:** **ADAPT-PATTERN.** Cannot reuse a .NET engine, and no visible NSE support, but the model-plug-in architecture and paper-brokerage abstraction are the blueprint for our engine interfaces and paper-trading flow.

### 2.5 Microsoft Qlib

- **URL:** https://github.com/microsoft/qlib
- **Purpose:** AI-oriented quant investment platform covering data processing, model training, backtesting, alpha seeking, risk modeling, portfolio optimization and order execution; now coupled with RD-Agent for LLM-automated factor research.
- **Architecture:** (1) Qlib data server with offline/online modes and a high-performance local binary data format + health checks; (2) workflow layer — `qrun` config-driven pipeline (YAML) + workflow-by-code; Recorder artifact system persists/reloads models & datasets; (3) Model Zoo benchmarked on Alpha158/Alpha360 (US + China); (4) Dataset Zoo; (5) RL framework incl. order execution; rolling retraining, DDG-DA concept-drift adaptation.
- **Important features:** Binary local time-series store; `qrun` end-to-end pipeline (dataset → train → backtest → report); Recorder experiment/artifact tracking with provenance; rolling retraining / drift adaptation; RD-Agent integration; Yahoo collector with explicit quality warning; CSV converter.
- **Technology stack:** Python (`pip install pyqlib`), conda recommended, Docker images, readthedocs, GitHub Actions.
- **License:** **MIT** (© Microsoft). Contributions require a CLA (irrelevant to us).
- **Maintenance status:** **ACTIVE** — pushed 2026-11-04; v0.9.8 released 2026-10-08. ~50.2k stars. README warns Yahoo-collected data "might not be perfect" and that some RL scripts "will not run correctly" without fixes.
- **Strengths:** Strongest ML research infrastructure of the group; config-driven reproducible workflows; artifact-tracking discipline; benchmark-zoo organization.
- **Limitations:** Market focus China/US; **India/NSE not visible**; README warns about Yahoo data quality; some scripts need fixes.
- **Features worth adapting for Project Alpha:** (1) declarative research workflow + artifact recorder (we implement ModelRun records with full metrics JSON as our recorder); (2) Alpha158-style named factor library pattern for our NSE feature sets; (3) rolling-retraining structure as our walk-forward retraining design; (4) local columnar store as our SQLite→bigger-store evolution path.
- **Security / compliance concerns:** README leads with an unreleased breaking change: artifact loading restricted behind `trusted=True` with per-component trust for local `.py` imports — untrusted artifact/code deserialization is a known risk class they are hardening; we mirror this by never executing model-authored code. Yahoo ToS implications.
- **Integration decision:** **ADAPT-PATTERN.** MIT allows code reuse but the platform is China/US-shaped; the durable value is the patterns (workflow + recorder, factor zoo, drift-adaptive retraining), which we port to our Python engine with NSE data.

### 2.6 vectorbt (polakowo)

- **URL:** https://github.com/polakowo/vectorbt
- **Purpose:** Vectorized backtesting toolkit: "trading research at scale" — explore data, build indicators/signals, compare thousands of ideas across assets/timeframes with NumPy/Numba (+ optional Rust engine). Community edition of VectorBT PRO.
- **Architecture:** Vectorized (not event-driven): portfolios simulated from arrays — `Portfolio.from_holding`, `from_signals` (entry/exit arrays), `from_orders` (explicit order arrays), `from_order_func` (state-dependent callbacks); records-based trade analytics; pandas accessors; parameter-grid broadcasting; caching/persistence; Plotly visualization.
- **Important features:** Fast portfolio simulation with fees/drawdown/trade inspection; parameter sweeps + heatmaps; **walk-forward optimization**; ML label generation; TA-Lib/Pandas TA integrations; `vbt.YFData.download`.
- **Technology stack:** Python + pandas/NumPy/Numba + Plotly; optional `vectorbt-rust`; CI + PyPI workflows; Docker Hub image.
- **License:** **Apache-2.0 with Commons Clause ("Fair Code")** — explicitly withholds the right to "Sell the Software", where selling includes providing a product/service whose value derives substantially from the software, even bundled/hosted for a fee.
- **Maintenance status:** **ACTIVE** — pushed 2026-11-08; v1.2.0 released 2026-10-19; re-invigorated v1.x with Rust engine. ~9.8k stars.
- **Strengths:** Unmatched speed for parameter sweeps and walk-forward research; elegant pandas-native API; strong plotting.
- **Limitations:** Community edition trails VectorBT PRO (no limit orders/leverage simulation in OSS edition); **no broker/execution integration** (simulation only); no NSE-specific support; **Commons Clause limits commercial usage**.
- **Features worth adapting for Project Alpha:** (1) `from_signals/from_orders` API shape as the interface of our own vectorized paper-trading/backtest simulator; (2) broadcast parameter grids → walk-forward loop; (3) records-based per-trade ledger + stats objects; (4) ML label generation from backtests.
- **Security / compliance concerns:** **The Commons Clause is the headline item**: safe as an internal research tool, not safe to vendor into a fee-charging product without legal review. yfinance usage subject to Yahoo ToS. Numba JIT adds server overhead.
- **Integration decision:** **ADAPT-PATTERN ONLY — no code vendoring.** We clone the API *design* (vectorized order simulation, walk-forward loop) inside our own Python engine and keep our license clean.

### 2.7 Additional research: OpenBB and freqtrade

#### OpenBB ("Open Data Platform", openbq-org)
- **URL:** https://github.com/openbq-org/OpenBB (OpenBB-finance redirects here)
- **Purpose:** Open-source toolset to integrate proprietary/licensed/public data sources into downstream apps (AI copilots, research dashboards) — "connect once, consume everywhere".
- **Architecture (short):** Provider/extension-based data backends; single typed Python client (`obb.equity.price.historical(...).to_dataframe()`); `openbb-api` FastAPI server; MCP server surface for AI agents; commercial Workspace UI above the OSS layer.
- **License:** **Apache-2.0**. **Maintenance:** **ACTIVE** (pushed 2026-11-10; ODP Desktop stable 2026-09-30; ~75k stars). **India/NSE:** not visible in fetched README (providers live in external docs).
- **Strengths:** Closest architectural analog to our data+agent layer; MCP-for-AI-agents pattern aligned with our orchestration. **Limitations:** data/research layer only (no backtest/risk engine); desirable UI is proprietary.
- **Worth adapting:** provider/extension registration pattern for our NSE data adapters; single typed-client API shape for our FastAPI engine; one-backend-many-surfaces delivery (REST for UI, JSON-CLI for agents).
- **Security/compliance:** Apache-2.0 clean; third-party key handling is the operator's job; explicit data-accuracy/liability disclaimers are a good precedent.
- **Integration decision:** **ADAPT-PATTERN** (selective code reuse of individual providers permitted if useful; wholesale adoption too heavy for v1).

#### freqtrade
- **URL:** https://github.com/freqtrade/freqtrade
- **Purpose:** Free, open-source **crypto** trading bot with backtesting, hyperopt, FreqAI adaptive ML, Telegram/webUI control.
- **Architecture (short):** bot loop with pluggable strategy classes; **Dry-run mode** ("run the bot without paying money" — paper trading against live data through the identical code path); FreqAI self-retraining; **SQLite persistence**; FreqUI + Telegram; ccxt exchange layer; Docker.
- **License:** **GPL-3.0 (strong copyleft — zero code reuse for our proprietary engine).** **Maintenance:** **ACTIVE** (2026.10 release 2026-10-30; ~56.7k stars). **India/NSE:** none (crypto only).
- **Worth adapting:** dry-run/live code-path parity (our paper engine shares the fill/charge code path with what a live path would use); hyperopt loss-function framing; SQLite order/trade schema; CLI + web UI control split.
- **Security/compliance:** GPL-3.0 is the dominant constraint; handles exchange keys + Telegram/webUI channels (auth & key-vaulting lessons); "USE AT YOUR OWN RISK" disclaimer template.
- **Integration decision:** **ADAPT-PATTERN ONLY** (patterns, never code, because of copyleft).

---

## 3. Synthesis — what Project Alpha takes from this research

1. **Committee graph (TradingAgents):** analysts → bull/bear debate with judge → risk gate → master decision; configurable rounds; per-agent evidence logs persisted for inspection.
2. **Compute/narration separation (FinRobot):** every number in a recommendation comes from deterministic Python; the LLM only narrates and argues over supplied evidence; an audit step verifies narrative-vs-evidence grounding before release.
3. **Settlement & reflection (TradingAgents) → Feature 1:** every agent prediction is settled against actual outcomes; agent weights update through a transparent, displayed formula; lessons feed future debates.
4. **Plug-in seams (Lean):** data feed → brokerage → fill model (slippage/charges) → buying power → risk manager are separate interfaces; the paper engine uses the same seams a live path would.
5. **Turbulence circuit breaker (FinRL) → India VIX rule:** deterministic trading-halt rule in the risk engine (e.g., VIX spike + daily-loss breach ⇒ halt), never an LLM decision.
6. **Workflow + recorder (qlib):** model training runs are recorded as artifacts (ModelRun rows with full metrics) so the Model Performance page shows only measured results.
7. **Vectorized simulation API (vectorbt) — design only:** our backtest-lite harness mimics `from_orders`/`from_signals` semantics without vendoring code (Commons Clause).
8. **Dry-run parity (freqtrade) — pattern only:** paper trading executes through the same seam implementations as the (optional, human-approved) live path would.

**Rejected / avoided:**
- Copying any GPL-3.0 code (freqtrade) into this codebase.
- Vendoring vectorbt into a potentially fee-based product (Commons Clause).
- Secret constants in source files (FinRL anti-pattern) — secrets are environment-only.
- Unauthenticated local APIs (FinRobot V2 caveat) — our API routes are localhost-bound behind the app shell in v1 and document the boundary.
- Scraping exchange/broker websites for data — prohibited by exchange terms and by our compliance checklist; only authorized APIs, mock data, and clearly-labeled unofficial Yahoo quotes are used.

**License obligations register:**
| Source | License | Obligation we accept |
|---|---|---|
| TradingAgents, FinRobot, Lean, OpenBB | Apache-2.0 | Keep LICENSE/NOTICE if code ever copied; patent grant respected; FinRobot trademark not used in our branding |
| FinRL, qlib | MIT | Keep copyright notice if code copied |
| TradingView Lightweight Charts | Apache-2.0 + attribution requirement | **Attribution notice + link to tradingview.com rendered in the chart UI (mandatory clause observed)** |
| LangGraph (reference) | MIT | License noted; we implement an original LangGraph-*style* state machine, not the library |
| vectorbt | Apache-2.0 + Commons Clause | No vendoring; design inspiration only |
| freqtrade | GPL-3.0 | No code reuse; patterns only |

**Maintenance status check method:** last commit/release dates read from each repo's `commits.atom` / `releases.atom` feeds and repo pages on 2026-11-11. All six primary repos were ACTIVE at compile time; re-verify before relying on any of them in production.
