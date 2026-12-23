# Open-Source Trading Framework Assessment — Alpha OS

Date: 2026-12-20
Scope: Six repositories requested for audit and selective integration.
Status: Phase 1 assessment complete. Phase 2 code integration NOT executed (see §7).

## 1. Repository comparison

| Repo | License | Version (as seen) | Stack | Role for Alpha OS | Decision |
|---|---|---|---|---|---|
| openbq-org/OpenBB | Apache-2.0 (V5; V4 Python packages were AGPL-3.0) | v5.0.0 | Python, FastAPI, Pydantic, MCP | Data-provider architecture / one backend many surfaces | ADAPT-PATTERN; no wholesale install |
| kernc/backtesting.py | AGPL-3.0 | 0.6.6 (2026-07-22) | Python, numpy, pandas, bokeh | Lightweight single-instrument backtest | REFERENCE ONLY (copyleft); do not vendor |
| freqtrade/freqtrade | GPL-3.0 | 2026.11 (2026-11-30) | Python, ccxt, SQLite, optuna | Hyperopt, FreqAI, dry-run parity, Telegram | STUDY ONLY; zero code reuse |
| nautechsystems/nautilus_trader | LGPL-3.0 | 2.0.0rc11 (v1.231.0 final 1.x) | Rust core + Python 3.13+, Redis/Postgres | Event-driven backtest + execution simulation | PRIMARY CANDIDATE (isolated service) |
| Eleven-Trading/TradeNote | GPL-3.0-or-later | 19.0.3 | Vue 3, Express, MongoDB/Parse | Trade journal, analytics, review | STUDY ONLY; build internal journal |
| TauricResearch/TradingAgents | Apache-2.0 | v1.0.x | Python, LangGraph, LLM providers | Multi-agent research debate + evidence handling | ADAPT-PATTERN already reflected in Alpha committee |

## 2. Dependency and license report

- OpenBB V5: `openbb-core` + provider packages; FastAPI, uvicorn, pydantic, requests/aiohttp, websockets; pandas optional. Apache-2.0 across V5 files. V4 providers under AGPL-3.0 are incompatible with closed distribution.
- backtesting.py: numpy, pandas, bokeh (3.0.x/3.2.x excluded), optional sambo/tqdm. AGPL-3.0. Embedding in a network service triggers source-disclosure obligations. Use as an external reference or independent tool only if the whole combined work can comply.
- freqtrade: ccxt, pandas>=3.0, SQLite, optuna, scikit-learn/LightGBM for FreqAI. GPL-3.0. Crypto exchange execution must not enter NSE execution layer.
- NautilusTrader: Rust wheel, Python 3.13–3.15 only (this project uses Python 3.11). LGPL-3.0 permits use as a separate library with notice; linking obligations apply to modifications of the library.
- TradeNote: Vue/Pinia, Express, Parse Server, MongoDB, Stripe, PostHog (opt-out). GPL-3.0-or-later. Do not copy code; build a compatible internal journal on the existing Prisma ledger.
- TradingAgents: LangGraph, LangChain provider libs, yfinance, pandas, stockstats. Apache-2.0. Pattern reuse is clean.

## 3. Compatibility assessment

- Python engine today: Python 3.11. NautilusTrader 2.x requires 3.13+; 1.x legacy supports older Python but is EOL after v1.231.0. Integrating Nautilus needs a separate Python 3.13 service/container, not replacement of the 3.11 kernel.
- Data: neither OpenBB V5 providers nor TradeNote/TradingAgents ship NSE derivatives/options coverage. NSE MCP integration already exists and stays the data gateway.
- No framework has an Indian broker adapter for the NSE execution layer; live trading remains disabled in code.
- Existing Alpha OS already has: Prisma ledger/OMS/risk, Python deterministic kernel, paper trading, options greeks, committee graph, MCP data facade. Per rules, do not add a second portfolio/order/risk manager.

## 4. Proposed integration architecture

```
NSE MCP servers (CM market + Bhavcopy)  -> existing mcp-client.ts gateway
        |
        v
Data validation / source verification (existing freshness + provenance)
        |
        v
Alpha deterministic kernel (Python 3.11)  <- single capital/position/order/risk ledger
        |
        +-- backtesting.py (optional, isolated, single-instrument experiments only)
        +-- NautilusTrader v2 service (Python 3.13, event-driven backtest/exec sim) 
        |       reports fills/PnL back into Alpha ledger via read-only adapter
        +-- internal journal (TradeNote-compatible schema, same Prisma DB, no duplicate trades)
        +-- committee/research (TradingAgents-style debate already present)
```

Rules:
- One authoritative capital ledger, one position ledger, one OMS, one risk enforcement, one audit trail.
- No framework may place orders or bypass the central risk manager.
- Nautilus live adapter disabled until an Indian broker adapter passes independent tests.
- All results carry engine name, version, and provenance.

## 5. Implementation plan

1. Add a `StrategyValidationPipeline` state model in the existing Python kernel covering the 13 stages. (Alpha already has several stages; map and fill gaps.)
2. Build a NautilusTrader 2.x isolated service (Python 3.13) as an experiment backend; expose only via internal read-only API. Start with NSE equity bars, then index and options.
3. Add backtesting.py as an optional single-instrument experiment runner behind a flag; do not import into engine core.
4. Add TradeNote-compatible journal schema fields to existing Prisma trade models (tags, setups, mistakes, diary, screenshots) without a second trade table.
5. Keep TradingAgents patterns in the existing committee graph.
6. Add pipeline gate tests for look-ahead, survivorship, data leakage, overfitting, costs, slippage, gaps, circuit limits, partial fills, rejections.

## 6. Gate rules for the unified pipeline

A strategy cannot advance on positive backtest return alone. Each stage emits a pass/fail record with evidence and metrics. Final live eligibility requires independent risk approval and owner authorization. Stale/unverified data blocks advancement.

## 7. Current status and known limitations

- Phase 1 assessment: done (this document).
- Phase 2 code integration: NOT executed. No repository was cloned or installed.
- Known blockers: NautilusTrader 2.x needs Python 3.13; AGPL/GPL repos cannot be vendored into this codebase; no NSE derivatives data coverage from any of the frameworks; no Indian broker adapter verified; no performance benchmarks were run.
- Next action requires approval of the integration plan above before code changes.

## 8. Final acceptance

Not accepted as an integration. This is a technical assessment only.

## 9. Phase 2A update (2026-12-20)

- Isolated PoC executed: WSL2 Ubuntu 26.04, Python 3.14.4, nautilus-trader 2.0.0rc11 in a separate venv.
- 60-bar NSE equity simulation: 2 orders, 2 fills, 1 position, final balance ₹100,027.80 from ₹100,000.
- 10,000-bar throughput: 0.66 s (~15,150 bars/s), peak RSS 198.7 MB.
- PoC tests: 6/6 PASS. Process kill/restart recovery PASS.
- Details in PHASE_2A_*.md, NAUTILUS_*.md, INDIAN_MARKET_DATA_PROVIDER_MATRIX.md, STRATEGY_VALIDATION_13_STAGE_MAPPING.md.
- Recommendation: PROCEED TO PHASE 2B only with approval, limited to isolated simulation boundary; RC version and Python 3.14 dependency are unresolved risks.

## 10. Phase 2B update (2026-12-20): controlled NautilusTrader integration (simulation only)

- **Integrated through an isolated boundary:** owner-only Next.js API `/api/simulation/nautilus` → validated job contract → local-process adapter (`wsl.exe`, isolated Python 3.14.4 venv with nautilus-trader 2.0.0rc11) → service `experiments/nautilus_poc/service.py` → structured result JSON → independent Alpha OS result validator → EvidenceRecord / PipelineStage (mapped to existing VALIDATE stage) / AuditLog. No Redis/Kafka/extra infrastructure.
- **Pipeline Center UI:** NautilusTrader experiment section added and labelled `SIMULATION — NOT LIVE TRADING`; no live execution control. Not visually verified in a browser.
- **Contracts:** job schema rejects missing fields, non-SIMULATION_ONLY jobs, over-budget capital (> owner budget or > 100,000 INR ceiling), options/F&O instruments, path traversal and tampered config hashes. Result contract returns detailed orders/fills/positions and a mark-to-market equity curve; Alpha OS independently validates identity, provenance, records, P&L/fee/drawdown arithmetic and rejects tampered/incomplete results as `INVALID_RESULT` (HTTP 200/exit 0 is never success by itself).
- **Existing architecture preserved:** no changes to `prisma/schema.prisma`, capital ledger, OMS, Risk Manager, paper trading, strategy approval, `engine/alpha/*` or `src/lib/engine.ts`. Pipeline decisions never auto-promote (`autoPromote: false`).
- **Engine comparison (same 300-bar TEST_ONLY synthetic fixture, SMA 20/50, ₹100,000):** Alpha engine net ₹2,106.73 (1 trade, fees ₹23.67, slippage ₹14.30) vs NautilusTrader net ₹1,112.70 (2 closed + 1 open position, 5 orders/fills, fees ₹100 flat, slippage ₹0). Differences are explained by documented conventions: next-open vs same-bar close execution, exit rules/end-of-period liquidation, sizing, statutory vs flat fees, slippage model, and account valuation (cash report vs mark-to-market fix). The second engine adds meaningful independent validation with limits (synthetic data only; no statutory cost/slippage/liquidity models).
- **Tests:** Phase 2B suite 55/55 PASS (job validation, real submit/validate, idempotency, timeout, crash, cancel, repeatability, financial tamper checks, security boundaries, comparison). Existing engine regression subset in isolated Python 3.11 venv: 186 passed. Backtest verdict tests: 32 passed. `tsc --noEmit` passed for backend modules before final UI/route additions; final typecheck did not complete due to host memory exhaustion.
- **Live API check:** unauthenticated GET 401; authenticated GET health 200 (Python 3.14.4, Nautilus 2.0.0rc11, comparison artifact present). Authenticated POST submit through the dev server could not finish because WSL failed to start under host RAM exhaustion (0x800705aa); adapter submit path passed in the test suite. UI visual check and DB evidence persistence via HTTP were not verified end-to-end.
- **Resources:** Nautilus peak RSS 165.9–198.7 MB (Phase 2A); end-to-end adapter job average 12.95 s (range 4.73–28.29 s, includes WSL cold start under memory pressure); out directory 0.47 MB; WSL venv 326 MB; optional test venv ~162 MB site-packages. Host has ~6.1 GB RAM; avoid running dev server and simulations concurrently when free RAM is low.
- **Rollback:** additive only (new files + one small PipelineCenter edit); no schema migration; procedure documented in `PHASE_2B_ROLLBACK_PLAN.md` (not destructively executed).
- **Deliverables:** `PHASE_2B_ARCHITECTURE_IMPLEMENTATION.md`, `NAUTILUS_INTEGRATION_SERVICE.md`, `SIMULATION_JOB_SCHEMA.md`, `SIMULATION_RESULT_SCHEMA.md`, `RESULT_VALIDATION_RULES.md`, `EXISTING_ENGINE_VS_NAUTILUS_COMPARISON.md`, `PHASE_2B_TEST_REPORT.md`, `PHASE_2B_SECURITY_REVIEW.md`, `PHASE_2B_RESOURCE_REPORT.md`, `PHASE_2B_ROLLBACK_PLAN.md`, `PHASE_2B_SKILL_EXECUTION_LOG.md`.
- **Status:** Phase 2B implemented within the simulation-only boundary; recommendation **ACCEPT WITH CONDITIONS** (independent review outstanding; Python 3.14.4 vs brief's 3.13; Nautilus 2.0.0rc11 RC; final typecheck/UI visual/live API submit not verified). Live trading, broker connectivity and production strategy activation remain NOT AUTHORISED.
