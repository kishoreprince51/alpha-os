# Pipeline Integration Map

How the eight pipelines named in the brief map onto existing Alpha OS components and the new modules. "Existing" means it was in the repository before this change and was not modified.

## Pipeline 1 — Market Data Pipeline

`DATA SOURCE → INGESTION → NORMALIZATION → VALIDATION → FRESHNESS → STORAGE → MARKET DATA EVENT`

| Stage | Implementation | Status |
|---|---|---|
| Source registry / ingestion / normalization / validation / freshness / storage | Existing Market Data Office: `src/lib/market-data/**`, `/api/market-data/**`, `MarketDataSource`, entitlements (`assertSourcePermitted`), `getBars` in `src/lib/prices.ts` | Existing, unchanged |
| Consumption by new modules | `src/lib/scanner/runner.ts`, `src/lib/market-intel/service.ts`, F&O route all read through `getBars(..., "RESEARCH")` / `getLastLabeledPrice`; bars carry `source` and timestamps | Integrated |
| Events | New writes emit audit records (`SCAN_RULE_RUN`, `MARKET_REPORT_GENERATED`); no new event bus | Partial (audit-based) |

Corporate actions, duplicate detection and retries remain as implemented in the existing market-data layer; not expanded here.

## Pipeline 2 — Market Intelligence Pipeline

`MARKET DATA → INDICATORS → MARKET BREADTH → SECTOR ANALYSIS → REGIME DETECTION → MARKET REPORT`

| Stage | Implementation |
|---|---|
| Market data | `loadMarketIntelPayload()` (local bars, labeled) |
| Indicators / breadth | `alpha/breadth.py` (existing), `alpha/indicators.py` (via regime) |
| Sector analysis | `market_intel._sector_stats` (new, uses instrument master sectors) |
| Regime detection | `alpha/regime.py` + `_regime_block` wrapper (confidence/methodology/validation) |
| Market report | `market_intel.generate_report` → `MarketReport` row → `NoticeboardPost` |

Status: **IMPLEMENTED** as a single engine call chain (`market.intel` → `market.report`), triggered from `/api/market-intelligence`.

## Pipeline 3 — Scanner Pipeline

`UNIVERSE → SCAN RULES → INDICATOR CALCULATION → CONDITION EVALUATION → RANKING → EVIDENCE → ALERT`

| Stage | Implementation |
|---|---|
| Universe | `loadUniverse` (Instrument master, exchange/sector/limit filters) |
| Scan rules | `validate_ruleset` + recursive `_eval_condition` in `scanner_rules.py` |
| Indicator calculation | `_series` over `alpha/indicators.py` + rolling stats, daily and resampled timeframes |
| Ranking | Existing `alpha.scanner.score_symbol` composite |
| Evidence | `_flatten_evidence` per condition, returned and stored in `ScanSignal` |
| Alert | Optional `sendTelegram` on new signals only |
| Persistence / scheduling | `ScanRun`, `ScanSignal` (unique `signalKey`), `ScanDefinition`, background scheduler |

Status: **IMPLEMENTED** (rule scans). Composite Discovery Scan path unchanged.

## Pipeline 4 — F&O Pipeline

`OPTION DATA → NORMALIZATION → GREEKS → OI ANALYSIS → IV ANALYSIS → STRATEGY PAYOFF → RISK ANALYSIS`

| Stage | Implementation |
|---|---|
| Option data | `mock.chain` — SIMULATED deterministic chain (one expiry per symbol) |
| Normalization / metrics | `fno.chain_metrics`, `fno.liquidity`, expiry filter in `/api/fno` |
| Greeks | `fno.bs_greeks` / `fno.greeks_portfolio` (Black-Scholes, r=6.5%, no dividend) |
| OI analysis | `fno.max_pain` (new), `fno.oi_buildup` (new), PCR/max OI from `chain_metrics` |
| IV analysis | `fno.iv_analytics` (rank/percentile blocked by missing history) |
| Strategy payoff | `fno.strategy` → `evaluate_strategy` with templates, payoff curve, scenarios |
| Risk analysis | Portfolio greeks, approximate margin with warning, expiry-risk block, undefined-risk warnings |

Status: **IMPLEMENTED** on SIMULATED data. Live chain, multi-expiry chains, historical option data: **BLOCKED BY DATA SOURCE / NOT IMPLEMENTED**.

## Pipeline 5 — Quantitative Research Pipeline

`STRATEGY → HISTORICAL DATA → BACKTEST → COST MODEL → WALK-FORWARD → OUT-OF-SAMPLE → PERFORMANCE REPORT`

Existing `backtest.run` engine + `/api/backtest` (entitlement gate, single-source guard, date-aware `paper.charges`, next-bar execution, train/test, folds, verdict classification, `BacktestRun` persistence). The upgrade adds metrics in the engine and the Backtest Lab UI. Status: **VERIFIED** (equity daily bars). F&O historical backtests, Monte Carlo, parameter sensitivity: **NOT IMPLEMENTED**.

## Pipeline 6 — AI Investment Research Pipeline

`MARKET INTELLIGENCE + SCANNER RESULTS + F&O ANALYSIS + STRATEGY RESULTS → RESEARCH AGENTS → ANALYST REVIEW → INVESTMENT COMMITTEE → RED TEAM → CEO DECISION → DECISION EVIDENCE`

| Element | Implementation | Status |
|---|---|---|
| Structured evidence from modules | Scan results with per-condition evidence (`ScanRun.resultsJson`, `ScanSignal.evidenceJson`); market intel payload; F&O analysis with labelled metrics; backtest verdict/metrics | New, persisted |
| Delivery to AI office | `POST /api/market-intelligence` writes a `NoticeboardPost` (`kind: RESEARCH`, `source: SYSTEM`) containing the report body and structured payload (`reportId`, `reportKind`, `dataLabel`, `generatedAt`). F&O analysis and backtest runs are audited (`FNO_ANALYZED`, `BACKTEST_RUN`). | Partial: noticeboard feed + audit; no automatic structured injection into every committee prompt |
| Research agents / analyst review / committee / red team / CEO / decision evidence | Existing office modules (`src/lib/office/**`, `src/lib/chief/**`, `src/lib/decision.ts`, `CommitteeSession`, `EvidenceRecord`, Decision Center, AI Committee page) | Existing, unchanged |
| Scanner → Committee | UI "Committee →" button sets the symbol and navigates to the existing AI Committee flow (same as before) | Integrated via existing UI flow |

Status: **PARTIALLY IMPLEMENTED**. Reports reach the office noticeboard and results are traceable in audit/store, but wiring structured payloads directly into the committee/CEO/red-team model prompts remains follow-up work.

## Pipeline 7 — Trade Authorization Pipeline

`APPROVED RESEARCH → TRADE PROPOSAL → POSITION SIZING → CAPITAL CONSTITUTION → RISK GATEWAY → PAPER EXECUTION`

- Existing: deterministic risk engine (`engine/alpha/risk.py`), capital constitution and virtual capital ceiling, paper order/position/trade flow, approval centre, kill switch. Live execution remains disabled by default and locked in code.
- This upgrade adds **no** execution path, **no** order placement, **no** broker integration, and **no** way for AI output or scanner signals to bypass the risk gateway. Scanner signals and market reports are research artifacts only.
- Status: existing controls **VERIFIED** (unchanged); no new bypass introduced.

## Pipeline 8 — Learning and Feedback Pipeline

`TRADE RESULTS → JOURNAL → PERFORMANCE ATTRIBUTION → STRATEGY REVIEW → RESEARCH MEMORY → FUTURE ANALYSIS`

- Existing: learning scheduler started in `instrumentation-node.ts` (exact-once trade learning, daily/weekly/monthly reviews), trade journal/learning pages, learning FTS.
- New artifacts are timestamped and queryable: `ScanSignal` (per-day dedupe, alert flag), `ScanRun` (params + results), `MarketReport` (kind, dayKey, label, body), audit logs. No automatic strategy modification or self-authorization was added.
- Status: **PARTIALLY IMPLEMENTED** for the new modules (data captured, structured feedback loop into learning not built).

## Cross-cutting: how the modules reuse existing systems

| System | Reuse / integration |
|---|---|
| QuantDinger | Existing adapter/catalog; unchanged; no code copied |
| Indicators/strategies | `alpha/indicators.py`, `alpha/scanner.py`, `alpha/fno.py`, `alpha/backtest.py`, `alpha/paper.py` |
| ADIE | Unchanged; no new calls |
| Pipeline Center / Strategy Validation | Existing dashboard referenced by Backtest Lab; unchanged |
| Chief Trading Agent, AI CEO, Investment Committee, Red Team | Unchanged; receive reports via noticeboard |
| Risk gateway / Capital Constitution | Unchanged; no execution paths added |
| Paper trading / Trade journal | Unchanged; backtest remains research only |
| Telegram agents | Existing `sendTelegram` reused for scan alerts (optional) |
| Reporting / notification | `NoticeboardPost` for reports; `AuditLog` for all new actions |

## Error handling summary

- Engine errors → `handleError` (HTTP envelope) or explicit codes. Telegram/noticeboard writes are best-effort and never block primary persistence. Scheduler failures are caught per definition and recorded in `lastStatus`. Missing data (e.g. no EQ instruments, unknown expiry, no index history) returns explicit errors/unavailable blocks rather than zeros or fabricated values.
