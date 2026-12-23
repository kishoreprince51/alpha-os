# EMPLOYEE SKILLS AUDIT — Project Alpha OS

**Generated:** 2026-11-29T00:04:10.834Z (script: `scripts/build_skills_registry.mjs`, evidence-resolved by `src/lib/skills/registry.ts`)
**Scope:** every employee in the live roster — no omissions, no invented evidence.

## Method

A skill is **IMPLEMENTED** only when its implementation file **and** a test file exist **and** the owning suite was executed and passed on this machine:

| Verified suite (this run) | Checks |
|---|---|
| `engine/tests` (pytest) | 103 passed |
| `scripts/test_market_data.mjs` | 70 passed |
| `scripts/test_office_v4.mjs` | 32 passed |
| `scripts/test_auth.mjs` | 28 passed |

Everything else degrades honestly: code without a passing test → **PARTIAL**; test present but suite not verified → **UNVERIFIED**; evidence file missing → **MISSING**; only the role prompt → **PROMPT_ONLY**; requires external credentials/weights/feeds → **BLOCKED**. Skill scores are computed, never self-assessed by an LLM.

## Organisation discovered

- **Departments:** 19
- **Employees:** 57 (13 core research floor + 5 Skills Lab + annex managers/specialists; CEO reporting to the human Owner)

## Workforce status totals

| Status | Skills |
|---|---|
| IMPLEMENTED | 129 |
| PARTIAL | 34 |
| UNVERIFIED | 0 |
| PROMPT_ONLY | 13 |
| MISSING | 17 |
| BLOCKED (external dependency) | 8 |
| OUTDATED | 0 |

## Competency summary by department

| Department | Employees | Avg score | High/Critical priority |
|---|---|---|---|
| AI Model and Agent Research | 2 | 59% | 0 |
| Backtesting and Simulation | 2 | 100% | 0 |
| Corporate Intelligence | 2 | 0% | 0 |
| Executive Management | 3 | 56% | 1 |
| F&O and Options Research | 2 | 72% | 1 |
| Fundamental Research | 3 | 0% | 1 |
| Knowledge Management, QA, Security and Observability | 4 | 78% | 0 |
| Macro Economics and Global Markets | 2 | 50% | 0 |
| Market Data Engineering | 9 | 85% | 0 |
| Market Intelligence | 3 | 78% | 1 |
| Market Microstructure | 3 | 78% | 0 |
| Portfolio Construction | 3 | 89% | 0 |
| Quantitative Research | 3 | 83% | 1 |
| Regulatory and Compliance Intelligence | 2 | 29% | 0 |
| Risk Management | 1 | 100% | 1 |
| Skills Intelligence and Agent Development | 5 | 70% | 1 |
| Strategy Research | 3 | 100% | 0 |
| Strategy Validation | 2 | 100% | 0 |
| Technical Research | 3 | 72% | 0 |

## Employee matrix (all 57)

| Employee | Dept | Title | Manager | Score | Priority | Status counts |
|---|---|---|---|---|---|---|
| The CEO (`master_manager`) | Executive Management | Chief Investment Officer | Owner (human) | 58% | High | I1/P5/U0/M0/B0/Pr0 |
| Arjun (`market_analyst`) | Market Intelligence | Market Analyst | Rajesh (MARKET_INTEL_MANAGER) | 100% | Low | I5/P0/U0/M0/B0/Pr0 |
| Priya (`news_analyst`) | Market Intelligence | News & Intelligence Analyst | Rajesh (MARKET_INTEL_MANAGER) | 50% | High | I1/P2/U0/M1/B0/Pr0 |
| Rajesh (`market_intel_manager`) | Market Intelligence | Market Intelligence Manager | The CEO (MASTER_MANAGER) | 83% | Low | I2/P1/U0/M0/B0/Pr0 |
| Vikram (`technical_analyst`) | Technical Research | Technical Analyst | Suresh (TECH_RESEARCH_MANAGER) | 83% | Medium | I10/P0/U0/M0/B0/Pr2 |
| Suresh (`tech_research_manager`) | Technical Research | Technical Research Manager | The CEO (MASTER_MANAGER) | 67% | Low | I2/P0/U0/M0/B0/Pr1 |
| Nikhil (`price_action_analyst`) | Technical Research | Price Action & Chart Pattern Analyst | Suresh (TECH_RESEARCH_MANAGER) | 67% | Medium | I2/P0/U0/M1/B0/Pr0 |
| Meera (`fundamental_analyst`) | Fundamental Research | Fundamental Analyst | Lakshmi (FUND_RESEARCH_MANAGER) | 0% | High | I0/P0/U0/M3/B0/Pr1 |
| Lakshmi (`fund_research_manager`) | Fundamental Research | Fundamental Research Manager | The CEO (MASTER_MANAGER) | 0% | Medium | I0/P0/U0/M2/B0/Pr0 |
| Ramesh (`valuation_analyst`) | Fundamental Research | Valuation Analyst | Lakshmi (FUND_RESEARCH_MANAGER) | 0% | Medium | I0/P0/U0/M2/B0/Pr0 |
| Rohan (`quant_analyst`) | Quantitative Research | Quantitative Analyst | Dr. Anand (QUANT_MANAGER) | 100% | Low | I6/P0/U0/M0/B0/Pr0 |
| Kavya (`kronos_specialist`) | Quantitative Research | Kronos Forecasting Specialist | Dr. Anand (QUANT_MANAGER) | 50% | High | I2/P0/U0/M0/B1/Pr1 |
| Dr. Anand (`quant_manager`) | Quantitative Research | Quant Manager | The CEO (MASTER_MANAGER) | 100% | Low | I2/P0/U0/M0/B0/Pr0 |
| Karan (`fno_specialist`) | F&O and Options Research | F&O Specialist | Sanjay (DERIVATIVES_MANAGER) | 43% | High | I3/P0/U0/M0/B2/Pr2 |
| Sanjay (`derivatives_manager`) | F&O and Options Research | Derivatives Manager | The CEO (MASTER_MANAGER) | 100% | Low | I2/P0/U0/M0/B0/Pr0 |
| Aditya (`bull_researcher`) | Portfolio Construction | Bull Researcher | Gita (PORTFOLIO_MANAGER) | 83% | Low | I2/P1/U0/M0/B0/Pr0 |
| Neha (`bear_researcher`) | Portfolio Construction | Bear Researcher | Gita (PORTFOLIO_MANAGER) | 83% | Low | I2/P1/U0/M0/B0/Pr0 |
| Gita (`portfolio_manager`) | Portfolio Construction | Portfolio Manager | The CEO (MASTER_MANAGER) | 100% | Low | I4/P0/U0/M0/B0/Pr0 |
| Sunita (`risk_manager`) | Risk Management | Chief Risk Officer | The CEO (MASTER_MANAGER) | 100% | Critical | I10/P0/U0/M0/B0/Pr0 |
| Dev (`operations_manager`) | Executive Management | Chief Operating Manager | The CEO (MASTER_MANAGER) | 60% | Low | I1/P4/U0/M0/B0/Pr0 |
| Tara (`executive_assistant`) | Executive Management | Executive Assistant | The CEO (MASTER_MANAGER) | 50% | Low | I0/P3/U0/M0/B0/Pr0 |
| Ishaan (`red_team`) | Knowledge Management, QA, Security and Observability | Skeptic / Red Team Auditor | Asha (TECH_KNOWLEDGE_MANAGER) | 100% | Low | I3/P0/U0/M0/B0/Pr0 |
| Asha (`tech_knowledge_manager`) | Knowledge Management, QA, Security and Observability | Technology & Knowledge Manager | The CEO (MASTER_MANAGER) | 88% | Low | I3/P1/U0/M0/B0/Pr0 |
| Manoj (`qa_agent`) | Knowledge Management, QA, Security and Observability | QA Engineer | Asha (TECH_KNOWLEDGE_MANAGER) | 75% | Low | I1/P1/U0/M0/B0/Pr0 |
| Kiran (`security_auditor`) | Knowledge Management, QA, Security and Observability | Security Auditor | Asha (TECH_KNOWLEDGE_MANAGER) | 50% | Low | I1/P1/U0/M0/B0/Pr1 |
| Dr. Nandini (`skills_dev_manager`) | Skills Intelligence and Agent Development | Skills Development Manager | The CEO (MASTER_MANAGER) | 75% | High | I5/P5/U0/M0/B0/Pr0 |
| Omkar (`github_discovery_agent`) | Skills Intelligence and Agent Development | GitHub Skills Discovery Agent | Dr. Nandini (SKILLS_DEV_MANAGER) | 100% | Low | I3/P0/U0/M0/B0/Pr0 |
| Rekha (`skills_evaluation_agent`) | Skills Intelligence and Agent Development | Skills Evaluation & Security Agent | Dr. Nandini (SKILLS_DEV_MANAGER) | 100% | Low | I3/P0/U0/M0/B0/Pr0 |
| Guru (`skill_trainer_agent`) | Skills Intelligence and Agent Development | Agent Skill Trainer | Dr. Nandini (SKILLS_DEV_MANAGER) | 25% | Low | I0/P1/U0/M0/B0/Pr1 |
| Vidya (`skills_version_agent`) | Skills Intelligence and Agent Development | Skills Performance & Version Control Agent | Dr. Nandini (SKILLS_DEV_MANAGER) | 50% | Low | I0/P3/U0/M0/B0/Pr0 |
| Harish (`data_eng_manager`) | Market Data Engineering | Market Data Engineering Manager | The CEO (MASTER_MANAGER) | 100% | Medium | I5/P0/U0/M0/B0/Pr0 |
| Vikas (`data_source_discovery_agent`) | Market Data Engineering | Data Source Discovery Specialist | Harish (DATA_ENG_MANAGER) | 100% | Low | I3/P0/U0/M0/B0/Pr0 |
| Anita (`live_market_data_agent`) | Market Data Engineering | Live Market Data Engineer | Harish (DATA_ENG_MANAGER) | 67% | Medium | I2/P0/U0/M0/B1/Pr0 |
| Gopal (`historical_data_agent`) | Market Data Engineering | Historical Data Engineer | Harish (DATA_ENG_MANAGER) | 67% | Medium | I2/P0/U0/M0/B0/Pr1 |
| Zoya (`fno_data_agent`) | Market Data Engineering | F&O Data Engineer | Harish (DATA_ENG_MANAGER) | 33% | Medium | I1/P0/U0/M0/B2/Pr0 |
| Arun (`data_validation_agent`) | Market Data Engineering | Data Validation Engineer | Harish (DATA_ENG_MANAGER) | 100% | Low | I4/P0/U0/M0/B0/Pr0 |
| Ritu (`data_normalisation_agent`) | Market Data Engineering | Data Normalisation Engineer | Harish (DATA_ENG_MANAGER) | 100% | Low | I2/P0/U0/M0/B0/Pr0 |
| Deepa (`api_integration_agent`) | Market Data Engineering | API Integration Engineer | Harish (DATA_ENG_MANAGER) | 100% | Low | I3/P0/U0/M0/B0/Pr0 |
| Mohan (`data_storage_agent`) | Market Data Engineering | Data Storage & Retention Engineer | Harish (DATA_ENG_MANAGER) | 100% | Low | I2/P0/U0/M0/B0/Pr0 |
| Farhan (`microstructure_manager`) | Market Microstructure | Microstructure Manager | The CEO (MASTER_MANAGER) | 100% | Low | I2/P0/U0/M0/B0/Pr0 |
| Bela (`liquidity_analyst`) | Market Microstructure | Liquidity & Spread Analyst | Farhan (MICROSTRUCTURE_MANAGER) | 67% | Medium | I2/P0/U0/M0/B1/Pr0 |
| Yash (`orderbook_analyst`) | Market Microstructure | Order Book & Volume Profile Analyst | Farhan (MICROSTRUCTURE_MANAGER) | 67% | Medium | I2/P0/U0/M0/B1/Pr0 |
| Pooja (`strategy_manager`) | Strategy Research | Strategy Research Manager | The CEO (MASTER_MANAGER) | 100% | Low | I2/P0/U0/M0/B0/Pr0 |
| Ravi (`momentum_analyst`) | Strategy Research | Momentum & Breakout Strategist | Pooja (STRATEGY_MANAGER) | 100% | Low | I4/P0/U0/M0/B0/Pr0 |
| Sneha (`mean_reversion_analyst`) | Strategy Research | Mean Reversion Strategist | Pooja (STRATEGY_MANAGER) | 100% | Low | I2/P0/U0/M0/B0/Pr0 |
| Amit (`validation_manager`) | Strategy Validation | Strategy Validation Manager | The CEO (MASTER_MANAGER) | 100% | Low | I2/P0/U0/M0/B0/Pr0 |
| Nisha (`walk_forward_analyst`) | Strategy Validation | Walk-Forward & Overfitting Analyst | Amit (VALIDATION_MANAGER) | 100% | Low | I2/P0/U0/M0/B0/Pr0 |
| Vivek (`simulation_manager`) | Backtesting and Simulation | Simulation Manager | The CEO (MASTER_MANAGER) | 100% | Low | I2/P0/U0/M0/B0/Pr0 |
| Ira (`backtest_engineer`) | Backtesting and Simulation | Backtest Engineer | Vivek (SIMULATION_MANAGER) | 100% | Low | I4/P0/U0/M0/B0/Pr0 |
| Meenakshi (`macro_manager`) | Macro Economics and Global Markets | Macro Research Manager | The CEO (MASTER_MANAGER) | 50% | Low | I1/P0/U0/M0/B0/Pr1 |
| Joe (`global_markets_analyst`) | Macro Economics and Global Markets | Global Markets & Currency Analyst | Meenakshi (MACRO_MANAGER) | 50% | Medium | I1/P1/U0/M1/B0/Pr0 |
| Narayan (`corp_intel_manager`) | Corporate Intelligence | Corporate Intelligence Manager | The CEO (MASTER_MANAGER) | 0% | Medium | I0/P0/U0/M1/B0/Pr1 |
| Divya (`earnings_analyst`) | Corporate Intelligence | Earnings & Corporate Actions Analyst | Narayan (CORP_INTEL_MANAGER) | 0% | Medium | I0/P0/U0/M2/B0/Pr1 |
| Justice Rao (`compliance_manager`) | Regulatory and Compliance Intelligence | Compliance Manager | The CEO (MASTER_MANAGER) | 33% | Medium | I0/P2/U0/M1/B0/Pr0 |
| Padma (`regulatory_watchdog`) | Regulatory and Compliance Intelligence | SEBI / NSE / BSE Regulatory Watchdog | Justice Rao (COMPLIANCE_MANAGER) | 25% | Medium | I0/P1/U0/M1/B0/Pr0 |
| Dr. Sangeeta (`ai_research_manager`) | AI Model and Agent Research | AI Research Manager | The CEO (MASTER_MANAGER) | 50% | Medium | I1/P1/U0/M1/B0/Pr0 |
| Abhay (`model_drift_analyst`) | AI Model and Agent Research | Model Drift & Forecasting Evaluation Analyst | Dr. Sangeeta (AI_RESEARCH_MANAGER) | 67% | Medium | I2/P0/U0/M1/B0/Pr0 |

## Per-employee detail

### The CEO — Chief Investment Officer (`master_manager`)

- **Department:** Executive Management · **Manager:** Owner (human) · **Permission level:** MANAGEMENT · **Trading permission:** NONE
- **Responsibilities:** Chair the committee with evidence-backed decisions; Report honestly to the owner; Escalate risk halts
- **Score:** 58% · **Priority:** High

| Skill | Status | Evidence | Note |
|---|---|---|---|
| FTS/BM25 knowledge retrieval | IMPLEMENTED | `src/lib/office/knowledge.ts` |  |
| Autonomous scheduler | PARTIAL | `src/lib/office/scheduler.ts`, `src/lib/workflow/engine.ts` | durable workflows with leases; restart-recovery covered by scripts/workflow_test.mjs (not re-run this session) |
| Owner day-end reporting | PARTIAL | `src/lib/office/reports.ts` | report pipeline exists; covered indirectly by office suite |
| Committee bull/bear debate | PARTIAL | `src/app/api/committee/run/route.ts` | LLM narrative requires provider credentials; template fallback tested via office suite |
| Telegram two-way updates (tracked) | PARTIAL | `src/lib/telegram.ts`, `src/lib/office/tg-inbound.ts` | no bot token in this environment — code path verified by auth suite boot only |
| Assignment planning/completion (tracked) | PARTIAL | `src/lib/office/assignments.ts` | allocation truthfulness covered by office t32 |

### Arjun — Market Analyst (`market_analyst`)

- **Department:** Market Intelligence · **Manager:** Rajesh (MARKET_INTEL_MANAGER) · **Permission level:** RESEARCH_ONLY · **Trading permission:** NONE
- **Responsibilities:** Market Analyst duties per department charter
- **Score:** 100% · **Priority:** Low

| Skill | Status | Evidence | Note |
|---|---|---|---|
| Market-regime classification | IMPLEMENTED | `engine/alpha/regime.py` |  |
| Quote ingestion + provenance | IMPLEMENTED | `src/lib/market-data/engine.ts`, `src/lib/market-data/normalise.ts` |  |
| Multi-timeframe confluence | IMPLEMENTED | `engine/alpha/indicators.py` |  |
| Trading-calendar / session phases | IMPLEMENTED | `src/lib/market-data/session.ts` |  |
| Freshness/source classification (tracked) | IMPLEMENTED | `src/lib/market-data/freshness.ts` |  |

### Priya — News & Intelligence Analyst (`news_analyst`)

- **Department:** Market Intelligence · **Manager:** Rajesh (MARKET_INTEL_MANAGER) · **Permission level:** RESEARCH_ONLY · **Trading permission:** NONE
- **Responsibilities:** News & Intelligence Analyst duties per department charter
- **Score:** 50% · **Priority:** High

| Skill | Status | Evidence | Note |
|---|---|---|---|
| News ingestion | PARTIAL | `prisma/schema.prisma` | NewsItem model + seed data; live RSS ingestion absent |
| Financial news sentiment (NLP) | MISSING | — | candidate to be verified by discovery cycle |
| News summarisation (LLM) | PARTIAL | `src/lib/llm.ts` | requires provider credentials |
| Macro event calendar (tracked) | IMPLEMENTED | `engine/alpha/events.py` |  |

### Rajesh — Market Intelligence Manager (`market_intel_manager`)

- **Department:** Market Intelligence · **Manager:** The CEO (MASTER_MANAGER) · **Permission level:** RESEARCH_ONLY · **Trading permission:** NONE
- **Responsibilities:** Market Intelligence Manager duties per department charter
- **Score:** 83% · **Priority:** Low

| Skill | Status | Evidence | Note |
|---|---|---|---|
| News ingestion | PARTIAL | `prisma/schema.prisma` | NewsItem model + seed data; live RSS ingestion absent |
| Quote ingestion + provenance | IMPLEMENTED | `src/lib/market-data/engine.ts`, `src/lib/market-data/normalise.ts` |  |
| Event-window gap-risk flags (tracked) | IMPLEMENTED | `engine/alpha/events.py` |  |

### Vikram — Technical Analyst (`technical_analyst`)

- **Department:** Technical Research · **Manager:** Suresh (TECH_RESEARCH_MANAGER) · **Permission level:** RESEARCH_ONLY · **Trading permission:** NONE
- **Responsibilities:** Technical Analyst duties per department charter
- **Score:** 83% · **Priority:** Medium

| Skill | Status | Evidence | Note |
|---|---|---|---|
| RSI calculation | IMPLEMENTED | `engine/alpha/indicators.py` |  |
| MACD calculation | IMPLEMENTED | `engine/alpha/indicators.py` |  |
| Bollinger Bands | IMPLEMENTED | `engine/alpha/indicators.py` |  |
| ATR / true range | IMPLEMENTED | `engine/alpha/indicators.py` |  |
| ADX / trend strength | IMPLEMENTED | `engine/alpha/indicators.py` |  |
| VWAP | IMPLEMENTED | `engine/alpha/indicators.py` |  |
| Supertrend | IMPLEMENTED | `engine/alpha/indicators.py` |  |
| Swing support/resistance levels | IMPLEMENTED | `engine/alpha/indicators.py` |  |
| Candlestick pattern detection | IMPLEMENTED | `engine/alpha/indicators.py` |  |
| Multi-timeframe confluence | IMPLEMENTED | `engine/alpha/indicators.py` |  |
| TA-Lib indicator breadth (tracked) | PROMPT_ONLY | — | candidate: TA-Lib/ta-lib-python (BSD-3) — evaluated by the Skills Lab, not integrated |
| Advanced chart-pattern recognition (ML) (tracked) | PROMPT_ONLY | — |  |

### Suresh — Technical Research Manager (`tech_research_manager`)

- **Department:** Technical Research · **Manager:** The CEO (MASTER_MANAGER) · **Permission level:** RESEARCH_ONLY · **Trading permission:** NONE
- **Responsibilities:** Technical Research Manager duties per department charter
- **Score:** 67% · **Priority:** Low

| Skill | Status | Evidence | Note |
|---|---|---|---|
| RSI calculation | IMPLEMENTED | `engine/alpha/indicators.py` |  |
| Multi-timeframe confluence | IMPLEMENTED | `engine/alpha/indicators.py` |  |
| TA-Lib indicator breadth (tracked) | PROMPT_ONLY | — | candidate: TA-Lib/ta-lib-python (BSD-3) — evaluated by the Skills Lab, not integrated |

### Nikhil — Price Action & Chart Pattern Analyst (`price_action_analyst`)

- **Department:** Technical Research · **Manager:** Suresh (TECH_RESEARCH_MANAGER) · **Permission level:** RESEARCH_ONLY · **Trading permission:** NONE
- **Responsibilities:** Price Action & Chart Pattern Analyst duties per department charter
- **Score:** 67% · **Priority:** Medium

| Skill | Status | Evidence | Note |
|---|---|---|---|
| Candlestick pattern detection | IMPLEMENTED | `engine/alpha/indicators.py` |  |
| Swing support/resistance levels | IMPLEMENTED | `engine/alpha/indicators.py` |  |
| Advanced chart-pattern recognition (ML) | MISSING | — |  |

### Meera — Fundamental Analyst (`fundamental_analyst`)

- **Department:** Fundamental Research · **Manager:** Lakshmi (FUND_RESEARCH_MANAGER) · **Permission level:** RESEARCH_ONLY · **Trading permission:** NONE
- **Responsibilities:** Fundamental Analyst duties per department charter
- **Score:** 0% · **Priority:** High

| Skill | Status | Evidence | Note |
|---|---|---|---|
| Fundamentals (financial statements) ingestion | MISSING | — |  |
| Valuation ratios (PE/PB/ROE) | MISSING | — |  |
| DCF / intrinsic-value models | MISSING | — |  |
| Earnings calendar data (tracked) | PROMPT_ONLY | — |  |

### Lakshmi — Fundamental Research Manager (`fund_research_manager`)

- **Department:** Fundamental Research · **Manager:** The CEO (MASTER_MANAGER) · **Permission level:** RESEARCH_ONLY · **Trading permission:** NONE
- **Responsibilities:** Fundamental Research Manager duties per department charter
- **Score:** 0% · **Priority:** Medium

| Skill | Status | Evidence | Note |
|---|---|---|---|
| Fundamentals (financial statements) ingestion | MISSING | — |  |
| Valuation ratios (PE/PB/ROE) | MISSING | — |  |

### Ramesh — Valuation Analyst (`valuation_analyst`)

- **Department:** Fundamental Research · **Manager:** Lakshmi (FUND_RESEARCH_MANAGER) · **Permission level:** RESEARCH_ONLY · **Trading permission:** NONE
- **Responsibilities:** Valuation Analyst duties per department charter
- **Score:** 0% · **Priority:** Medium

| Skill | Status | Evidence | Note |
|---|---|---|---|
| Valuation ratios (PE/PB/ROE) | MISSING | — |  |
| DCF / intrinsic-value models | MISSING | — |  |

### Rohan — Quantitative Analyst (`quant_analyst`)

- **Department:** Quantitative Research · **Manager:** Dr. Anand (QUANT_MANAGER) · **Permission level:** RESEARCH_ONLY · **Trading permission:** NONE
- **Responsibilities:** Quantitative Analyst duties per department charter
- **Score:** 100% · **Priority:** Low

| Skill | Status | Evidence | Note |
|---|---|---|---|
| Feature engineering for ML | IMPLEMENTED | `engine/alpha/quant.py` |  |
| Walk-forward validation | IMPLEMENTED | `engine/alpha/quant.py` |  |
| ML prediction with honest metrics | IMPLEMENTED | `engine/alpha/quant.py` |  |
| Market-regime classification (tracked) | IMPLEMENTED | `engine/alpha/regime.py` |  |
| Factor research (IC, OOS, redundancy, experiments) (tracked) | IMPLEMENTED | `engine/alpha/factors.py` |  |
| Parameter sensitivity + look-ahead guards (tracked) | IMPLEMENTED | `engine/alpha/robustness.py` |  |

### Kavya — Kronos Forecasting Specialist (`kronos_specialist`)

- **Department:** Quantitative Research · **Manager:** Dr. Anand (QUANT_MANAGER) · **Permission level:** RESEARCH_ONLY · **Trading permission:** NONE
- **Responsibilities:** Kronos Forecasting Specialist duties per department charter
- **Score:** 50% · **Priority:** High

| Skill | Status | Evidence | Note |
|---|---|---|---|
| Statistical forecasting fallback (labelled) | IMPLEMENTED | `engine/alpha/kronos.py` |  |
| Forecast error / calibration tracking | IMPLEMENTED | `engine/alpha/kronos.py` | partial coverage — drift monitoring absent |
| Kronos-mini real model inference | BLOCKED | — | weights from github.com/shiyu-coder/Kronos (HF: NeoQuasar/Kronos-base) not present in this environment |
| Model drift monitoring (tracked) | PROMPT_ONLY | — |  |

### Dr. Anand — Quant Manager (`quant_manager`)

- **Department:** Quantitative Research · **Manager:** The CEO (MASTER_MANAGER) · **Permission level:** RESEARCH_ONLY · **Trading permission:** NONE
- **Responsibilities:** Quant Manager duties per department charter
- **Score:** 100% · **Priority:** Low

| Skill | Status | Evidence | Note |
|---|---|---|---|
| Feature engineering for ML | IMPLEMENTED | `engine/alpha/quant.py` |  |
| Walk-forward validation | IMPLEMENTED | `engine/alpha/quant.py` |  |

### Karan — F&O Specialist (`fno_specialist`)

- **Department:** F&O and Options Research · **Manager:** Sanjay (DERIVATIVES_MANAGER) · **Permission level:** RESEARCH_ONLY · **Trading permission:** NONE
- **Responsibilities:** F&O Specialist duties per department charter
- **Score:** 43% · **Priority:** High

| Skill | Status | Evidence | Note |
|---|---|---|---|
| Black-Scholes greeks | IMPLEMENTED | `engine/alpha/fno.py`, `src/lib/market-data/greeks.ts` |  |
| Option payoff / strategy legs | IMPLEMENTED | `engine/alpha/fno.py` |  |
| Option-chain metrics + liquidity validation | IMPLEMENTED | `engine/alpha/fno.py` |  |
| Live option-chain / OI feed | BLOCKED | — | no authorised NSE feed; scraping forbidden — metrics only from sourced data |
| Max-pain analysis (tracked) | PROMPT_ONLY | — |  |
| Implied-volatility surface (tracked) | PROMPT_ONLY | — |  |
| Market-depth (L2) access (tracked) | BLOCKED | — | requires an authorised/exchange feed — the app honestly reports UNAVAILABLE (test t65) |

### Sanjay — Derivatives Manager (`derivatives_manager`)

- **Department:** F&O and Options Research · **Manager:** The CEO (MASTER_MANAGER) · **Permission level:** RESEARCH_ONLY · **Trading permission:** NONE
- **Responsibilities:** Derivatives Manager duties per department charter
- **Score:** 100% · **Priority:** Low

| Skill | Status | Evidence | Note |
|---|---|---|---|
| Black-Scholes greeks | IMPLEMENTED | `engine/alpha/fno.py`, `src/lib/market-data/greeks.ts` |  |
| Option-chain metrics + liquidity validation | IMPLEMENTED | `engine/alpha/fno.py` |  |

### Aditya — Bull Researcher (`bull_researcher`)

- **Department:** Portfolio Construction · **Manager:** Gita (PORTFOLIO_MANAGER) · **Permission level:** RESEARCH_ONLY · **Trading permission:** NONE
- **Responsibilities:** Bull Researcher duties per department charter
- **Score:** 83% · **Priority:** Low

| Skill | Status | Evidence | Note |
|---|---|---|---|
| Committee bull/bear debate | PARTIAL | `src/app/api/committee/run/route.ts` | LLM narrative requires provider credentials; template fallback tested via office suite |
| Quote ingestion + provenance | IMPLEMENTED | `src/lib/market-data/engine.ts`, `src/lib/market-data/normalise.ts` |  |
| FTS/BM25 knowledge retrieval (tracked) | IMPLEMENTED | `src/lib/office/knowledge.ts` |  |

### Neha — Bear Researcher (`bear_researcher`)

- **Department:** Portfolio Construction · **Manager:** Gita (PORTFOLIO_MANAGER) · **Permission level:** RESEARCH_ONLY · **Trading permission:** NONE
- **Responsibilities:** Bear Researcher duties per department charter
- **Score:** 83% · **Priority:** Low

| Skill | Status | Evidence | Note |
|---|---|---|---|
| Committee bull/bear debate | PARTIAL | `src/app/api/committee/run/route.ts` | LLM narrative requires provider credentials; template fallback tested via office suite |
| Quote ingestion + provenance | IMPLEMENTED | `src/lib/market-data/engine.ts`, `src/lib/market-data/normalise.ts` |  |
| FTS/BM25 knowledge retrieval (tracked) | IMPLEMENTED | `src/lib/office/knowledge.ts` |  |

### Gita — Portfolio Manager (`portfolio_manager`)

- **Department:** Portfolio Construction · **Manager:** The CEO (MASTER_MANAGER) · **Permission level:** RESEARCH_ONLY · **Trading permission:** NONE
- **Responsibilities:** Portfolio Manager duties per department charter
- **Score:** 100% · **Priority:** Low

| Skill | Status | Evidence | Note |
|---|---|---|---|
| Portfolio optimisation (weight-centric allocators) | IMPLEMENTED | `engine/alpha/portfolio.py` | equal/min-var/mean-var/risk-parity/inverse-vol + risk-constraint overlay; PyPortfolioOpt kept as cross-validation reference |
| Portfolio accounting / P&L | IMPLEMENTED | `engine/alpha/paper.py` |  |
| Correlation-aware portfolio exposure (tracked) | IMPLEMENTED | `engine/alpha/portfolio.py` |  |
| Rebalancing simulation with cost accounting (tracked) | IMPLEMENTED | `engine/alpha/portfolio.py` |  |

### Sunita — Chief Risk Officer (`risk_manager`)

- **Department:** Risk Management · **Manager:** The CEO (MASTER_MANAGER) · **Permission level:** RISK_GATE · **Trading permission:** NONE
- **Responsibilities:** Enforce deterministic risk limits; Own the kill switch; Block any trade failing the gate
- **Score:** 100% · **Priority:** Critical

| Skill | Status | Evidence | Note |
|---|---|---|---|
| Deterministic position sizing | IMPLEMENTED | `engine/alpha/risk.py` |  |
| Daily-loss / weekly-drawdown limits | IMPLEMENTED | `engine/alpha/risk.py` |  |
| Kill switch override | IMPLEMENTED | `engine/alpha/risk.py`, `src/app/api/risk/kill/route.ts` |  |
| Leverage prohibition | IMPLEMENTED | `engine/alpha/risk.py` |  |
| Consecutive-loss halt | IMPLEMENTED | `engine/alpha/risk.py` |  |
| Symbol/sector exposure limits | IMPLEMENTED | `engine/alpha/risk.py` |  |
| Peak-to-trough drawdown analytics | IMPLEMENTED | `engine/alpha/risk.py` | portfolio-level DD curves partial |
| Monte-Carlo / bootstrap robustness analysis (tracked) | IMPLEMENTED | `engine/alpha/robustness.py` |  |
| Correlation-aware portfolio exposure (tracked) | IMPLEMENTED | `engine/alpha/portfolio.py` |  |
| Parameter sensitivity + look-ahead guards (tracked) | IMPLEMENTED | `engine/alpha/robustness.py` |  |

### Dev — Chief Operating Manager (`operations_manager`)

- **Department:** Executive Management · **Manager:** The CEO (MASTER_MANAGER) · **Permission level:** MANAGEMENT · **Trading permission:** NONE
- **Responsibilities:** Chief Operating Manager duties per department charter
- **Score:** 60% · **Priority:** Low

| Skill | Status | Evidence | Note |
|---|---|---|---|
| Crash recovery / dead-letter | PARTIAL | `src/lib/workflow/engine.ts` | leases + reconciler implemented; restart test not re-run this session |
| Assignment planning/completion | PARTIAL | `src/lib/office/assignments.ts` | allocation truthfulness covered by office t32 |
| Owner budget gate | PARTIAL | `src/lib/budget.ts` | enforced in order placement; budget coherence covered by QA fix commit |
| Kill switch override | IMPLEMENTED | `engine/alpha/risk.py`, `src/app/api/risk/kill/route.ts` |  |
| Owner day-end reporting (tracked) | PARTIAL | `src/lib/office/reports.ts` | report pipeline exists; covered indirectly by office suite |

### Tara — Executive Assistant (`executive_assistant`)

- **Department:** Executive Management · **Manager:** The CEO (MASTER_MANAGER) · **Permission level:** MANAGEMENT · **Trading permission:** NONE
- **Responsibilities:** Executive Assistant duties per department charter
- **Score:** 50% · **Priority:** Low

| Skill | Status | Evidence | Note |
|---|---|---|---|
| Noticeboard publishing | PARTIAL | `src/lib/office/store.ts` |  |
| Owner day-end reporting | PARTIAL | `src/lib/office/reports.ts` | report pipeline exists; covered indirectly by office suite |
| Committee bull/bear debate (tracked) | PARTIAL | `src/app/api/committee/run/route.ts` | LLM narrative requires provider credentials; template fallback tested via office suite |

### Ishaan — Skeptic / Red Team Auditor (`red_team`)

- **Department:** Knowledge Management, QA, Security and Observability · **Manager:** Asha (TECH_KNOWLEDGE_MANAGER) · **Permission level:** QA_SECURITY · **Trading permission:** NONE
- **Responsibilities:** Skeptic / Red Team Auditor duties per department charter
- **Score:** 100% · **Priority:** Low

| Skill | Status | Evidence | Note |
|---|---|---|---|
| FTS/BM25 knowledge retrieval | IMPLEMENTED | `src/lib/office/knowledge.ts` |  |
| Freshness/source classification | IMPLEMENTED | `src/lib/market-data/freshness.ts` |  |
| OHLC / timestamp validation (tracked) | IMPLEMENTED | `src/lib/market-data/validation.ts` |  |

### Asha — Technology & Knowledge Manager (`tech_knowledge_manager`)

- **Department:** Knowledge Management, QA, Security and Observability · **Manager:** The CEO (MASTER_MANAGER) · **Permission level:** QA_SECURITY · **Trading permission:** NONE
- **Responsibilities:** Technology & Knowledge Manager duties per department charter
- **Score:** 88% · **Priority:** Low

| Skill | Status | Evidence | Note |
|---|---|---|---|
| FTS/BM25 knowledge retrieval | IMPLEMENTED | `src/lib/office/knowledge.ts` |  |
| Vector/FTS infrastructure | IMPLEMENTED | `src/lib/office/knowledge.ts` |  |
| Automated test frameworks | IMPLEMENTED | `engine/tests`, `scripts/test_market_data.mjs` |  |
| LLM tracing / observability (tracked) | PARTIAL | `src/lib/llm.ts` | provider stats + breaker exist; full tracing absent |

### Manoj — QA Engineer (`qa_agent`)

- **Department:** Knowledge Management, QA, Security and Observability · **Manager:** Asha (TECH_KNOWLEDGE_MANAGER) · **Permission level:** QA_SECURITY · **Trading permission:** NONE
- **Responsibilities:** QA Engineer duties per department charter
- **Score:** 75% · **Priority:** Low

| Skill | Status | Evidence | Note |
|---|---|---|---|
| Automated test frameworks | IMPLEMENTED | `engine/tests`, `scripts/test_market_data.mjs` |  |
| Secrets hygiene audit (tracked) | PARTIAL | `src/lib/audit.ts`, `.gitignore` | redact() + gitignore policy; periodic scanner absent |

### Kiran — Security Auditor (`security_auditor`)

- **Department:** Knowledge Management, QA, Security and Observability · **Manager:** Asha (TECH_KNOWLEDGE_MANAGER) · **Permission level:** QA_SECURITY · **Trading permission:** NONE
- **Responsibilities:** Security Auditor duties per department charter
- **Score:** 50% · **Priority:** Low

| Skill | Status | Evidence | Note |
|---|---|---|---|
| Secrets hygiene audit | PARTIAL | `src/lib/audit.ts`, `.gitignore` | redact() + gitignore policy; periodic scanner absent |
| Dependency/manifest security screening | IMPLEMENTED | `src/lib/skills/github.ts` |  |
| Continuous vulnerability scanning (tracked) | PROMPT_ONLY | — |  |

### Dr. Nandini — Skills Development Manager (`skills_dev_manager`)

- **Department:** Skills Intelligence and Agent Development · **Manager:** The CEO (MASTER_MANAGER) · **Permission level:** SKILLS_ADMIN · **Trading permission:** NONE
- **Responsibilities:** Audit the whole workforce's skills; Research GitHub for capability upgrades; Propose tested, reversible upgrades
- **Score:** 75% · **Priority:** High

| Skill | Status | Evidence | Note |
|---|---|---|---|
| Workforce audit + registry | IMPLEMENTED | `src/lib/skills/registry.ts`, `src/lib/skills/manager.ts` |  |
| Skill lifecycle orchestration | PARTIAL | `src/lib/skills/lifecycle.ts` | 12-stage pipeline; API actions exercised manually, dedicated suite partial |
| GitHub repository search (rate-limit aware) | IMPLEMENTED | `src/lib/skills/github.ts` |  |
| License compatibility checking | IMPLEMENTED | `src/lib/skills/manager.ts` |  |
| Upgrade proposals + owner approval | PARTIAL | `src/lib/skills/lifecycle.ts` | approval flow implemented; merge-through-PR requires GitHub credentials (BLOCKED) |
| Repository classification (tracked) | IMPLEMENTED | `src/lib/skills/github.ts` |  |
| Dependency/manifest security screening (tracked) | IMPLEMENTED | `src/lib/skills/github.ts` |  |
| Training programs (tracked) | PARTIAL | `src/lib/skills/lifecycle.ts` |  |
| Skill version tracking (tracked) | PARTIAL | `src/lib/skills/lifecycle.ts` |  |
| Upgrade rollback (tracked) | PARTIAL | `src/lib/skills/lifecycle.ts` |  |

### Omkar — GitHub Skills Discovery Agent (`github_discovery_agent`)

- **Department:** Skills Intelligence and Agent Development · **Manager:** Dr. Nandini (SKILLS_DEV_MANAGER) · **Permission level:** SKILLS_ADMIN · **Trading permission:** NONE
- **Responsibilities:** GitHub Skills Discovery Agent duties per department charter
- **Score:** 100% · **Priority:** Low

| Skill | Status | Evidence | Note |
|---|---|---|---|
| GitHub repository search (rate-limit aware) | IMPLEMENTED | `src/lib/skills/github.ts` |  |
| Repository classification | IMPLEMENTED | `src/lib/skills/github.ts` |  |
| Dependency/manifest security screening (tracked) | IMPLEMENTED | `src/lib/skills/github.ts` |  |

### Rekha — Skills Evaluation & Security Agent (`skills_evaluation_agent`)

- **Department:** Skills Intelligence and Agent Development · **Manager:** Dr. Nandini (SKILLS_DEV_MANAGER) · **Permission level:** SKILLS_ADMIN · **Trading permission:** NONE
- **Responsibilities:** Skills Evaluation & Security Agent duties per department charter
- **Score:** 100% · **Priority:** Low

| Skill | Status | Evidence | Note |
|---|---|---|---|
| Dependency/manifest security screening | IMPLEMENTED | `src/lib/skills/github.ts` |  |
| License compatibility checking | IMPLEMENTED | `src/lib/skills/manager.ts` |  |
| Repository classification (tracked) | IMPLEMENTED | `src/lib/skills/github.ts` |  |

### Guru — Agent Skill Trainer (`skill_trainer_agent`)

- **Department:** Skills Intelligence and Agent Development · **Manager:** Dr. Nandini (SKILLS_DEV_MANAGER) · **Permission level:** SKILLS_ADMIN · **Trading permission:** NONE
- **Responsibilities:** Agent Skill Trainer duties per department charter
- **Score:** 25% · **Priority:** Low

| Skill | Status | Evidence | Note |
|---|---|---|---|
| Training programs | PARTIAL | `src/lib/skills/lifecycle.ts` |  |
| Agent evaluation benchmarks (tracked) | PROMPT_ONLY | — |  |

### Vidya — Skills Performance & Version Control Agent (`skills_version_agent`)

- **Department:** Skills Intelligence and Agent Development · **Manager:** Dr. Nandini (SKILLS_DEV_MANAGER) · **Permission level:** SKILLS_ADMIN · **Trading permission:** NONE
- **Responsibilities:** Skills Performance & Version Control Agent duties per department charter
- **Score:** 50% · **Priority:** Low

| Skill | Status | Evidence | Note |
|---|---|---|---|
| Skill version tracking | PARTIAL | `src/lib/skills/lifecycle.ts` |  |
| Upgrade rollback | PARTIAL | `src/lib/skills/lifecycle.ts` |  |
| Upgrade proposals + owner approval (tracked) | PARTIAL | `src/lib/skills/lifecycle.ts` | approval flow implemented; merge-through-PR requires GitHub credentials (BLOCKED) |

### Harish — Market Data Engineering Manager (`data_eng_manager`)

- **Department:** Market Data Engineering · **Manager:** The CEO (MASTER_MANAGER) · **Permission level:** DATA_ENGINEERING · **Trading permission:** NONE
- **Responsibilities:** Market Data Engineering Manager duties per department charter
- **Score:** 100% · **Priority:** Medium

| Skill | Status | Evidence | Note |
|---|---|---|---|
| Quote ingestion + provenance | IMPLEMENTED | `src/lib/market-data/engine.ts`, `src/lib/market-data/normalise.ts` |  |
| Provider registry + capability model | IMPLEMENTED | `src/lib/market-data/registry.ts` |  |
| OHLC / timestamp validation | IMPLEMENTED | `src/lib/market-data/validation.ts` |  |
| Freshness/source classification (tracked) | IMPLEMENTED | `src/lib/market-data/freshness.ts` |  |
| Bad-data quarantine (tracked) | IMPLEMENTED | `src/lib/market-data/engine.ts` |  |

### Vikas — Data Source Discovery Specialist (`data_source_discovery_agent`)

- **Department:** Market Data Engineering · **Manager:** Harish (DATA_ENG_MANAGER) · **Permission level:** DATA_ENGINEERING · **Trading permission:** NONE
- **Responsibilities:** Data Source Discovery Specialist duties per department charter
- **Score:** 100% · **Priority:** Low

| Skill | Status | Evidence | Note |
|---|---|---|---|
| Provider registry + capability model | IMPLEMENTED | `src/lib/market-data/registry.ts` |  |
| Provider adapter framework | IMPLEMENTED | `src/lib/market-data/adapters/yahoo.ts`, `src/lib/market-data/adapters/mock.ts` |  |
| Paid-vendor owner-approval gate (tracked) | IMPLEMENTED | `src/lib/market-data/registry.ts` |  |

### Anita — Live Market Data Engineer (`live_market_data_agent`)

- **Department:** Market Data Engineering · **Manager:** Harish (DATA_ENG_MANAGER) · **Permission level:** DATA_ENGINEERING · **Trading permission:** NONE
- **Responsibilities:** Live Market Data Engineer duties per department charter
- **Score:** 67% · **Priority:** Medium

| Skill | Status | Evidence | Note |
|---|---|---|---|
| Quote ingestion + provenance | IMPLEMENTED | `src/lib/market-data/engine.ts`, `src/lib/market-data/normalise.ts` |  |
| Freshness/source classification | IMPLEMENTED | `src/lib/market-data/freshness.ts` |  |
| Authorised live exchange feed (tracked) | BLOCKED | — | requires licensed vendor / exchange authorisation |

### Gopal — Historical Data Engineer (`historical_data_agent`)

- **Department:** Market Data Engineering · **Manager:** Harish (DATA_ENG_MANAGER) · **Permission level:** DATA_ENGINEERING · **Trading permission:** NONE
- **Responsibilities:** Historical Data Engineer duties per department charter
- **Score:** 67% · **Priority:** Medium

| Skill | Status | Evidence | Note |
|---|---|---|---|
| EOD history sync (append-only) | IMPLEMENTED | `src/lib/market-data/engine.ts` |  |
| OHLC / timestamp validation | IMPLEMENTED | `src/lib/market-data/validation.ts` |  |
| Corporate-actions adjustment (tracked) | PROMPT_ONLY | — | yfinance corporate-actions endpoints (Apache-2.0) — to be evaluated |

### Zoya — F&O Data Engineer (`fno_data_agent`)

- **Department:** Market Data Engineering · **Manager:** Harish (DATA_ENG_MANAGER) · **Permission level:** DATA_ENGINEERING · **Trading permission:** NONE
- **Responsibilities:** F&O Data Engineer duties per department charter
- **Score:** 33% · **Priority:** Medium

| Skill | Status | Evidence | Note |
|---|---|---|---|
| Live option-chain / OI feed | BLOCKED | — | no authorised NSE feed; scraping forbidden — metrics only from sourced data |
| Option-chain metrics + liquidity validation | IMPLEMENTED | `engine/alpha/fno.py` |  |
| Market-depth (L2) access (tracked) | BLOCKED | — | requires an authorised/exchange feed — the app honestly reports UNAVAILABLE (test t65) |

### Arun — Data Validation Engineer (`data_validation_agent`)

- **Department:** Market Data Engineering · **Manager:** Harish (DATA_ENG_MANAGER) · **Permission level:** DATA_ENGINEERING · **Trading permission:** NONE
- **Responsibilities:** Data Validation Engineer duties per department charter
- **Score:** 100% · **Priority:** Low

| Skill | Status | Evidence | Note |
|---|---|---|---|
| OHLC / timestamp validation | IMPLEMENTED | `src/lib/market-data/validation.ts` |  |
| Bad-data quarantine | IMPLEMENTED | `src/lib/market-data/engine.ts` |  |
| Cross-source conflict detection | IMPLEMENTED | `src/lib/market-data/validation.ts` |  |
| Trading-calendar / session phases (tracked) | IMPLEMENTED | `src/lib/market-data/session.ts` |  |

### Ritu — Data Normalisation Engineer (`data_normalisation_agent`)

- **Department:** Market Data Engineering · **Manager:** Harish (DATA_ENG_MANAGER) · **Permission level:** DATA_ENGINEERING · **Trading permission:** NONE
- **Responsibilities:** Data Normalisation Engineer duties per department charter
- **Score:** 100% · **Priority:** Low

| Skill | Status | Evidence | Note |
|---|---|---|---|
| Symbol normalisation | IMPLEMENTED | `src/lib/market-data/normalise.ts` |  |
| IST timezone normalisation | IMPLEMENTED | `src/lib/market-data/normalise.ts`, `src/lib/market-data/session.ts` |  |

### Deepa — API Integration Engineer (`api_integration_agent`)

- **Department:** Market Data Engineering · **Manager:** Harish (DATA_ENG_MANAGER) · **Permission level:** DATA_ENGINEERING · **Trading permission:** NONE
- **Responsibilities:** API Integration Engineer duties per department charter
- **Score:** 100% · **Priority:** Low

| Skill | Status | Evidence | Note |
|---|---|---|---|
| Provider adapter framework | IMPLEMENTED | `src/lib/market-data/adapters/yahoo.ts`, `src/lib/market-data/adapters/mock.ts` |  |
| Paid-vendor owner-approval gate | IMPLEMENTED | `src/lib/market-data/registry.ts` |  |
| Provider registry + capability model (tracked) | IMPLEMENTED | `src/lib/market-data/registry.ts` |  |

### Mohan — Data Storage & Retention Engineer (`data_storage_agent`)

- **Department:** Market Data Engineering · **Manager:** Harish (DATA_ENG_MANAGER) · **Permission level:** DATA_ENGINEERING · **Trading permission:** NONE
- **Responsibilities:** Data Storage & Retention Engineer duties per department charter
- **Score:** 100% · **Priority:** Low

| Skill | Status | Evidence | Note |
|---|---|---|---|
| Bad-data quarantine | IMPLEMENTED | `src/lib/market-data/engine.ts` |  |
| Backtest engine (tracked) | IMPLEMENTED | `engine/alpha/backtest.py` |  |

### Farhan — Microstructure Manager (`microstructure_manager`)

- **Department:** Market Microstructure · **Manager:** The CEO (MASTER_MANAGER) · **Permission level:** RESEARCH_ONLY · **Trading permission:** NONE
- **Responsibilities:** Microstructure Manager duties per department charter
- **Score:** 100% · **Priority:** Low

| Skill | Status | Evidence | Note |
|---|---|---|---|
| Quote ingestion + provenance | IMPLEMENTED | `src/lib/market-data/engine.ts`, `src/lib/market-data/normalise.ts` |  |
| Trading-calendar / session phases | IMPLEMENTED | `src/lib/market-data/session.ts` |  |

### Bela — Liquidity & Spread Analyst (`liquidity_analyst`)

- **Department:** Market Microstructure · **Manager:** Farhan (MICROSTRUCTURE_MANAGER) · **Permission level:** RESEARCH_ONLY · **Trading permission:** NONE
- **Responsibilities:** Liquidity & Spread Analyst duties per department charter
- **Score:** 67% · **Priority:** Medium

| Skill | Status | Evidence | Note |
|---|---|---|---|
| Market-depth (L2) access | BLOCKED | — | requires an authorised/exchange feed — the app honestly reports UNAVAILABLE (test t65) |
| Quote ingestion + provenance | IMPLEMENTED | `src/lib/market-data/engine.ts`, `src/lib/market-data/normalise.ts` |  |
| Trading-calendar / session phases (tracked) | IMPLEMENTED | `src/lib/market-data/session.ts` |  |

### Yash — Order Book & Volume Profile Analyst (`orderbook_analyst`)

- **Department:** Market Microstructure · **Manager:** Farhan (MICROSTRUCTURE_MANAGER) · **Permission level:** RESEARCH_ONLY · **Trading permission:** NONE
- **Responsibilities:** Order Book & Volume Profile Analyst duties per department charter
- **Score:** 67% · **Priority:** Medium

| Skill | Status | Evidence | Note |
|---|---|---|---|
| Market-depth (L2) access | BLOCKED | — | requires an authorised/exchange feed — the app honestly reports UNAVAILABLE (test t65) |
| Quote ingestion + provenance (tracked) | IMPLEMENTED | `src/lib/market-data/engine.ts`, `src/lib/market-data/normalise.ts` |  |
| Trading-calendar / session phases (tracked) | IMPLEMENTED | `src/lib/market-data/session.ts` |  |

### Pooja — Strategy Research Manager (`strategy_manager`)

- **Department:** Strategy Research · **Manager:** The CEO (MASTER_MANAGER) · **Permission level:** RESEARCH_ONLY · **Trading permission:** NONE
- **Responsibilities:** Strategy Research Manager duties per department charter
- **Score:** 100% · **Priority:** Low

| Skill | Status | Evidence | Note |
|---|---|---|---|
| Strategy simulation harness | IMPLEMENTED | `engine/alpha/backtest.py` |  |
| Backtest engine (tracked) | IMPLEMENTED | `engine/alpha/backtest.py` |  |

### Ravi — Momentum & Breakout Strategist (`momentum_analyst`)

- **Department:** Strategy Research · **Manager:** Pooja (STRATEGY_MANAGER) · **Permission level:** RESEARCH_ONLY · **Trading permission:** NONE
- **Responsibilities:** Momentum & Breakout Strategist duties per department charter
- **Score:** 100% · **Priority:** Low

| Skill | Status | Evidence | Note |
|---|---|---|---|
| Strategy simulation harness | IMPLEMENTED | `engine/alpha/backtest.py` |  |
| Backtest engine | IMPLEMENTED | `engine/alpha/backtest.py` |  |
| ML prediction with honest metrics (tracked) | IMPLEMENTED | `engine/alpha/quant.py` |  |
| Factor research (IC, OOS, redundancy, experiments) (tracked) | IMPLEMENTED | `engine/alpha/factors.py` |  |

### Sneha — Mean Reversion Strategist (`mean_reversion_analyst`)

- **Department:** Strategy Research · **Manager:** Pooja (STRATEGY_MANAGER) · **Permission level:** RESEARCH_ONLY · **Trading permission:** NONE
- **Responsibilities:** Mean Reversion Strategist duties per department charter
- **Score:** 100% · **Priority:** Low

| Skill | Status | Evidence | Note |
|---|---|---|---|
| Strategy simulation harness | IMPLEMENTED | `engine/alpha/backtest.py` |  |
| Backtest engine | IMPLEMENTED | `engine/alpha/backtest.py` |  |

### Amit — Strategy Validation Manager (`validation_manager`)

- **Department:** Strategy Validation · **Manager:** The CEO (MASTER_MANAGER) · **Permission level:** RESEARCH_ONLY · **Trading permission:** NONE
- **Responsibilities:** Strategy Validation Manager duties per department charter
- **Score:** 100% · **Priority:** Low

| Skill | Status | Evidence | Note |
|---|---|---|---|
| Walk-forward validation | IMPLEMENTED | `engine/alpha/quant.py` |  |
| Automated test frameworks (tracked) | IMPLEMENTED | `engine/tests`, `scripts/test_market_data.mjs` |  |

### Nisha — Walk-Forward & Overfitting Analyst (`walk_forward_analyst`)

- **Department:** Strategy Validation · **Manager:** Amit (VALIDATION_MANAGER) · **Permission level:** RESEARCH_ONLY · **Trading permission:** NONE
- **Responsibilities:** Walk-Forward & Overfitting Analyst duties per department charter
- **Score:** 100% · **Priority:** Low

| Skill | Status | Evidence | Note |
|---|---|---|---|
| Walk-forward validation | IMPLEMENTED | `engine/alpha/quant.py` |  |
| Monte-Carlo / bootstrap robustness analysis (tracked) | IMPLEMENTED | `engine/alpha/robustness.py` |  |

### Vivek — Simulation Manager (`simulation_manager`)

- **Department:** Backtesting and Simulation · **Manager:** The CEO (MASTER_MANAGER) · **Permission level:** RESEARCH_ONLY · **Trading permission:** NONE
- **Responsibilities:** Simulation Manager duties per department charter
- **Score:** 100% · **Priority:** Low

| Skill | Status | Evidence | Note |
|---|---|---|---|
| Backtest engine | IMPLEMENTED | `engine/alpha/backtest.py` |  |
| Slippage modelling | IMPLEMENTED | `engine/alpha/backtest.py` |  |

### Ira — Backtest Engineer (`backtest_engineer`)

- **Department:** Backtesting and Simulation · **Manager:** Vivek (SIMULATION_MANAGER) · **Permission level:** RESEARCH_ONLY · **Trading permission:** NONE
- **Responsibilities:** Backtest Engineer duties per department charter
- **Score:** 100% · **Priority:** Low

| Skill | Status | Evidence | Note |
|---|---|---|---|
| Backtest engine | IMPLEMENTED | `engine/alpha/backtest.py` |  |
| Date-aware Indian charges model | IMPLEMENTED | `engine/alpha/paper.py` |  |
| Slippage modelling | IMPLEMENTED | `engine/alpha/backtest.py` |  |
| Parameter sensitivity + look-ahead guards (tracked) | IMPLEMENTED | `engine/alpha/robustness.py` |  |

### Meenakshi — Macro Research Manager (`macro_manager`)

- **Department:** Macro Economics and Global Markets · **Manager:** The CEO (MASTER_MANAGER) · **Permission level:** RESEARCH_ONLY · **Trading permission:** NONE
- **Responsibilities:** Macro Research Manager duties per department charter
- **Score:** 50% · **Priority:** Low

| Skill | Status | Evidence | Note |
|---|---|---|---|
| Macro event calendar | IMPLEMENTED | `engine/alpha/events.py` |  |
| FX / currency data (tracked) | PROMPT_ONLY | — |  |

### Joe — Global Markets & Currency Analyst (`global_markets_analyst`)

- **Department:** Macro Economics and Global Markets · **Manager:** Meenakshi (MACRO_MANAGER) · **Permission level:** RESEARCH_ONLY · **Trading permission:** NONE
- **Responsibilities:** Global Markets & Currency Analyst duties per department charter
- **Score:** 50% · **Priority:** Medium

| Skill | Status | Evidence | Note |
|---|---|---|---|
| Macro event calendar | IMPLEMENTED | `engine/alpha/events.py` |  |
| FX / currency data | MISSING | — |  |
| News summarisation (LLM) (tracked) | PARTIAL | `src/lib/llm.ts` | requires provider credentials |

### Narayan — Corporate Intelligence Manager (`corp_intel_manager`)

- **Department:** Corporate Intelligence · **Manager:** The CEO (MASTER_MANAGER) · **Permission level:** RESEARCH_ONLY · **Trading permission:** NONE
- **Responsibilities:** Corporate Intelligence Manager duties per department charter
- **Score:** 0% · **Priority:** Medium

| Skill | Status | Evidence | Note |
|---|---|---|---|
| Corporate filings intelligence | MISSING | — |  |
| Earnings calendar data (tracked) | PROMPT_ONLY | — |  |

### Divya — Earnings & Corporate Actions Analyst (`earnings_analyst`)

- **Department:** Corporate Intelligence · **Manager:** Narayan (CORP_INTEL_MANAGER) · **Permission level:** RESEARCH_ONLY · **Trading permission:** NONE
- **Responsibilities:** Earnings & Corporate Actions Analyst duties per department charter
- **Score:** 0% · **Priority:** Medium

| Skill | Status | Evidence | Note |
|---|---|---|---|
| Corporate filings intelligence | MISSING | — |  |
| Earnings calendar data | MISSING | — |  |
| Corporate-actions adjustment (tracked) | PROMPT_ONLY | — | yfinance corporate-actions endpoints (Apache-2.0) — to be evaluated |

### Justice Rao — Compliance Manager (`compliance_manager`)

- **Department:** Regulatory and Compliance Intelligence · **Manager:** The CEO (MASTER_MANAGER) · **Permission level:** RESEARCH_ONLY · **Trading permission:** NONE
- **Responsibilities:** Compliance Manager duties per department charter
- **Score:** 33% · **Priority:** Medium

| Skill | Status | Evidence | Note |
|---|---|---|---|
| SEBI/NSE/BSE circular monitoring | MISSING | — |  |
| Secrets hygiene audit | PARTIAL | `src/lib/audit.ts`, `.gitignore` | redact() + gitignore policy; periodic scanner absent |
| News ingestion (tracked) | PARTIAL | `prisma/schema.prisma` | NewsItem model + seed data; live RSS ingestion absent |

### Padma — SEBI / NSE / BSE Regulatory Watchdog (`regulatory_watchdog`)

- **Department:** Regulatory and Compliance Intelligence · **Manager:** Justice Rao (COMPLIANCE_MANAGER) · **Permission level:** RESEARCH_ONLY · **Trading permission:** NONE
- **Responsibilities:** SEBI / NSE / BSE Regulatory Watchdog duties per department charter
- **Score:** 25% · **Priority:** Medium

| Skill | Status | Evidence | Note |
|---|---|---|---|
| SEBI/NSE/BSE circular monitoring | MISSING | — |  |
| News ingestion (tracked) | PARTIAL | `prisma/schema.prisma` | NewsItem model + seed data; live RSS ingestion absent |

### Dr. Sangeeta — AI Research Manager (`ai_research_manager`)

- **Department:** AI Model and Agent Research · **Manager:** The CEO (MASTER_MANAGER) · **Permission level:** RESEARCH_ONLY · **Trading permission:** NONE
- **Responsibilities:** AI Research Manager duties per department charter
- **Score:** 50% · **Priority:** Medium

| Skill | Status | Evidence | Note |
|---|---|---|---|
| Agent evaluation benchmarks | MISSING | — |  |
| Statistical forecasting fallback (labelled) | IMPLEMENTED | `engine/alpha/kronos.py` |  |
| Multi-agent orchestration tooling (tracked) | PARTIAL | `src/lib/workflow/engine.ts` | in-house durable workflows; external frameworks evaluated-only |

### Abhay — Model Drift & Forecasting Evaluation Analyst (`model_drift_analyst`)

- **Department:** AI Model and Agent Research · **Manager:** Dr. Sangeeta (AI_RESEARCH_MANAGER) · **Permission level:** RESEARCH_ONLY · **Trading permission:** NONE
- **Responsibilities:** Model Drift & Forecasting Evaluation Analyst duties per department charter
- **Score:** 67% · **Priority:** Medium

| Skill | Status | Evidence | Note |
|---|---|---|---|
| Model drift monitoring | MISSING | — |  |
| Forecast error / calibration tracking | IMPLEMENTED | `engine/alpha/kronos.py` | partial coverage — drift monitoring absent |
| ML prediction with honest metrics (tracked) | IMPLEMENTED | `engine/alpha/quant.py` |  |

