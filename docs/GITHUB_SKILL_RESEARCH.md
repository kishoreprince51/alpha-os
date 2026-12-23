# GITHUB SKILL RESEARCH — Project Alpha OS

**Research date:** 2026-11-29 · **Researcher:** Skills Development & Enablement Manager (GitHub Discovery/Evaluation agents)
**Method:** every repository below was verified via live web search on this date — name, URL, licence and activity were checked before being recorded. Nothing on this page is invented; where a fact could not be confirmed, it says so.

## Decision policy

`ALLOWED` (MIT / Apache-2.0 / BSD / ISC) → eligible for evaluation → upgrade proposal → owner approval.
`REVIEW` (copyleft-lite / Commons Clause / unverified licence) → evaluation only, no integration until resolved.
`DENIED` (GPL / AGPL / SSPL) → **never integrated**; may be read as reference.
`BLOCKED` — capable and permitted, but impossible in this environment (weights, credentials, feeds).

## Researched repositories (15)

| Repository | Licence (verified) | Maintenance (verified) | For whom | Skill it provides | Verdict | Integration difficulty | Expected benefit |
|---|---|---|---|---|---|---|---|
| [ranaroussi/yfinance](https://github.com/ranaroussi/yfinance) | Apache-2.0 (LICENSE.txt verified) | very active | Historical Data Agent | Corporate-actions-adjusted history, fundamentals endpoints | **EVALUATE** | low (adapter pattern exists in `src/lib/market-data/adapters/yahoo.ts`) | corporate actions + fundamentals close two MISSING gaps |
| [TA-Lib/ta-lib-python](https://github.com/ta-lib/ta-lib-python) | BSD-3-Clause (org repo listing verified) | revived, active 2025+ (ta-lib.org FAQ) | Technical Analyst | ~160 indicator breadth beyond in-house set | **EVALUATE** | medium (native lib; Windows wheels published) | cross-validate in-house indicators; add ADX-family breadth |
| [bukosabino/ta](https://github.com/bukosabino/ta) | MIT (per PyPI metadata — re-verify at integration) | active | Technical Research Manager | pure-pandas TA feature engineering | **EVALUATE** (lighter alternative to TA-Lib, no native build) | low | fast feature frames for the quant ML pipeline |
| [PyPortfolio/PyPortfolioOpt](https://github.com/PyPortfolio/PyPortfolioOpt) (moved from robertmartin8) | MIT (pyproject verified) | maintained, JOSS-published | Portfolio Manager (Gita) | efficient frontier, Black-Litterman, HRP | **APPROVED FOR EVALUATION — top priority** | low-medium | closes the largest required gap (portfolio optimisation) |
| [ranaroussi/quantstats](https://github.com/ranaroussi/quantstats) | Apache-2.0 (file headers verified 2019-2025) | active | Validation Manager, CEO reporting | Sharpe/Sortino/Calmar, drawdown reports | **EVALUATE** | low | owner-facing performance tear-sheets; cross-check in-house metrics |
| [polakowo/vectorbt](https://github.com/polakowo/vectorbt) | Apache-2.0 **with Commons Clause** (PyPI verified — fair-code) | active | Backtest Engineer | vectorised mass backtesting | **REVIEW** — Commons Clause forbids selling it as a service; internal research use acceptable | medium-high | 1000x faster parameter sweeps in the Strategy Lab |
| [jugaad-py/jugaad-data](https://github.com/jugaad-py/jugaad-data) | **not verified this pass** — repo and PyPI presence confirmed only | active (NSE/RBI data) | Data Source Discovery Agent | NSE/EI historical + live index data | **REVIEW** — licence + NSE terms must be cleared before any use | low (if permitted) | second independent NSE source for cross-validation |
| [mementum/backtrader](https://github.com/mementum/backtrader) | GPL-3.0 (repo verified) | original stalled; community forks | Backtest Engineer | event-driven backtesting | **DENIED** (copyleft; in-house engine already tested — 10 tests) | — | reference reading only |
| [kernc/backtesting.py](https://github.com/kernc/backtesting.py) | AGPL-3.0 (repo + setup.py verified) | community fork `lucit-backtesting` continues | Backtest Engineer | strategy backtesting | **DENIED** for embedding; reference only | — | — |
| [OpenBB-finance/OpenBB](https://github.com/OpenBB-finance/OpenBB) | **changed AGPL-3.0 → Apache-2.0** (release notes verified; re-verify at integration) | very active | Data Source Discovery | data platform/router | **DENIED for embedding** (platform-scale dependency); reference for adapter design | — | design reference only |
| [AI4Finance-Foundation/FinRL](https://github.com/AI4Finance-Foundation/FinRL) | MIT (org verified, ~17k stars) | active | Quant Analyst (Rohan) | deep-RL trading research | **NOT RECOMMENDED now** — heavy, research-grade; revisit only with owner request | high | uncertain vs. current ML walk-forward (already tested) |
| [QuantLib/QuantLib](https://github.com/QuantLib/QuantLib) | BSD-3 (quantlib.org verified) — **note: `pulp-platform/quantlib` is an unrelated DNN project** | active | F&O Specialist | full pricing library | **NOT RECOMMENDED now** — C++ build weight; greeks/payoff already implemented and tested | high | marginal over in-house BS greeks |
| [facebookresearch/faiss](https://github.com/facebookresearch/faiss) | MIT (LICENSE verified since v1.5.2) | active | Knowledge/QA | vector similarity search | **NOT NEEDED NOW** — SQLite FTS5/BM25 covers current corpus; revisit if embeddings land | medium | future-proofing only |
| [shiyu-coder/Kronos](https://github.com/shiyu-coder/Kronos) + HF `NeoQuasar/Kronos-base` | to verify at integration (paper: arXiv 2508.02739) | active (paper Aug 2025) | Kronos Specialist (Kavya) | real K-line foundation-model forecasts | **BLOCKED** — weights/GPU unavailable here; adapter + honest labelling already implemented and tested (fallback) | medium (weights download + inference runtime) | replaces labelled statistical fallback with the real model |
| [huggingface/transformers](https://github.com/huggingface/transformers) | Apache-2.0 | very active | Kronos Specialist | model runtime dependency for Kronos | **BLOCKED** (same rationale) | — | — |

## Role → repository mapping (high-priority gaps only)

| Employee | Gap | Repository | Status |
|---|---|---|---|
| Gita (PORTFOLIO_MANAGER) | Portfolio optimisation | PyPortfolioOpt (MIT) | EVALUATE — top priority |
| Vikram (TECHNICAL_ANALYST) | Indicator breadth | TA-Lib python (BSD-3) / ta (MIT) | EVALUATE |
| Gopal (HISTORICAL_DATA_AGENT) | Corporate actions | yfinance (Apache-2.0) | EVALUATE |
| Amit (VALIDATION_MANAGER) | Tear-sheet analytics | quantstats (Apache-2.0) | EVALUATE |
| Kavya (KRONOS_SPECIALIST) | Real model | Kronos + transformers | BLOCKED (weights/GPU) |
| Zoya (FNO_DATA_AGENT) | OI / depth | — | BLOCKED (no authorised feed; scraping forbidden) |
| Priya (NEWS_ANALYST) | Sentiment NLP | to be found in next weekly discovery cycle | MISSING |
| Padma (REGULATORY_WATCHDOG) | SEBI circulars | to be found in next weekly discovery cycle | MISSING |
| Divya (EARNINGS_ANALYST) | Filings/earnings data | to be found in next weekly discovery cycle | MISSING |

## Totals (this pass)

- Researched: **15** repositories (all licence/activity statements above verified via web search on 2026-11-29, or explicitly marked unverified).
- Approved for evaluation: **5** (yfinance, TA-Lib python, ta, PyPortfolioOpt, quantstats).
- Rejected: **4** (backtrader GPL-3.0, backtesting.py AGPL-3.0, OpenBB embedding, FinRL not-recommended; QuantLib/faiss deferred as not-needed).
- Review: **2** (vectorbt Commons Clause, jugaad-data licence unverified).
- Blocked: **2** (Kronos + transformers — external weights/GPU).

Nothing has been installed or integrated by this research pass — integration only happens through the upgrade policy (docs/SKILLS_UPGRADE_POLICY.md) with owner approval.
