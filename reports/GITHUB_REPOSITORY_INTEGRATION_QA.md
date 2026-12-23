# 03 — GITHUB REPOSITORY RESEARCH AND INTEGRATION QA (PHASE B)

**Verification method:** GitHub REST API `GET /repos/{owner}/{repo}` unauthenticated (52/52 returned HTTP 200 on 2026-12-06), plus full-tree dependency and source-reference search. Metadata saved to `/tmp/gh_audit.json`. The organisation URL `https://github.com/tradingstrategy-ai` was treated as an organisation; `tradingstrategy-ai/trade-executor` was inspected as its relevant repository.

**Corrected malformed link:** `https://github.com/cu emacro/finmarketpy` → `https://github.com/cuemacro/finmarketpy` (documented correction; the corrected repo resolved 200).

## 1. Headline result

> **52 repositories reviewed. 0 verified integrations.** There is no package dependency, Python import, vendored source, submodule or runtime call to any of the 52 repositories anywhere in the application.

Evidence:

- `package.json` dependencies contain no trading/backtest engine (only Next/React/Prisma/UI/sharp/docx).
- `engine/requirements.txt` contains numpy, pandas, scikit-learn, xgboost, scipy, pytest, fastapi, uvicorn — **no backtrader/vectorbt/nautilus/backtesting.py/Lean/etc.**
- A source-wide grep for all 52 project names found **no code reference**; the only conceptual citation is `engine/alpha/portfolio.py`, which documents that its weight-centric design was *adopted from FinRL-X's architecture (MIT)* — an architecture reference, not a dependency or copied runtime.

Therefore every repository is classified **NOT_INTEGRATED**. Some informed design ideas (walk-forward validation, purged splits, multi-agent separation) exist in Project Alpha, but they are original implementations and cannot be credited as integrations.

## 2. Existence, maintenance and licence summary

| Licence | Count | Repositories |
|---|---|---|
| MIT | 18 | jesse, hftbacktest, akquant, TradingGym, Vibe-Trading, AutoHedge, CloddsBot, trump2cash, prediction-market-analysis, claude-trading-skills, day-trader-skill, daily-trending, github-trending-api, Trending-Deep-Learning, ML4T, two Packt books, Roibal crypto bots |
| Apache-2.0 | 11 | Lean, qtpylib, investing-algorithm-framework, EliteQuant, ai_quant_trade, QuantDinger, FinRL-Trading, Stock-Prediction-Models, finmarketpy, hummingbot, algotrader |
| No licence file | 9 | AI-Trader, quantskills, awesome-systematic-trading, Quant-Developers-Resources, github-trending-repos, Awesome-Quant-ML-Trading, algorithmic-trading-python, awesome-algorithmic-trading, algorithmic_trading_book |
| `NOASSERTION` / custom | 7 | rqalpha, vectorbt, pybroker, OsEngine, ToolsOfTheTrade, tribeca, trade-executor |
| GPL-3.0 | 2 | backtrader, pysystemtrade |
| AGPL-3.0 | 2 | backtesting.py, openalgo |
| LGPL-3.0 | 1 | nautilus_trader |
| BSD-3-Clause | 1 | — |
| CC-BY-SA-4.0 | 1 | — |

**Archived:** `maxbbraun/trump2cash`, `huseinzol05/Stock-Prediction-Models`.
**Copyleft risk if ever integrated:** backtrader (GPL-3.0), backtesting.py (AGPL-3.0), openalgo (AGPL-3.0), nautilus_trader (LGPL-3.0), plus 9 unlicensed repositories (all rights reserved by default).

## 3. Capability comparison against Project Alpha

| Area | Strong external option | Project Alpha implementation | Integration |
|---|---|---|---|
| Backtesting | backtrader / vectorbt / Lean | Own `engine/alpha/backtest.py` (daily OHLC) | NOT_INTEGRATED |
| Portfolio backtest | vectorbt / Lean | Own `backtest_portfolio.py` | NOT_INTEGRATED |
| Live/paper execution | nautilus_trader / openalgo | Own paper OMS + inert broker adapters | NOT_INTEGRATED |
| Multi-agent research | Vibe-Trading / AutoHedge | Own 60-role office + deterministic decision engine | NOT_INTEGRATED (architecture reference only) |
| ML for trading | FinRL-Trading / ML4T | Own scikit-learn walk-forward labs | NOT_INTEGRATED |
| Trending discovery | github-trending-api / daily-trending | Own GitHub REST client in skills module | NOT_INTEGRATED |
| Trading skills | claude-trading-skills / quantskills | 11 locally authored skills + SkillsDirectory client | NOT_INTEGRATED |

## 4. Security and licence assessment

- No third-party code is executed, so there is no current supply-chain exposure from these repositories.
- If any copyleft or unlicensed repository is later integrated, legal review is mandatory; AGPL (backtesting.py, openalgo) is incompatible with a proprietary hosted service without release obligations.
- Version pinning and commit attribution are **not applicable today** because nothing is installed. Any future integration must pin a commit, record the licence and add an SBOM entry.
- None of the repositories was cloned or executed during this audit; no arbitrary code was run.

## 5. Per-repository classification

The full 52-row table with existence, language, licence, archive state, last push and classification is in **`04_GITHUB_INTEGRATION_TESTS.md`** (and its alias `GITHUB_INTEGRATION_TESTS.md`).

## 6. Verdict

| Gate 1 element | Result |
|---|---|
| Repository existence verified | PASS (52/52) |
| Metadata/licence/archived state captured | PASS |
| Dependency compatibility | NOT_APPLICABLE (not integrated) |
| Integration location / runtime call | FAIL — none exists |
| Sandbox execution tests | NOT_APPLICABLE (nothing integrated) |
| Trending discovery workflow executed | NOT_TESTED |
| Overall GitHub integration gate | **FAIL (no integrations to verify)** |

The documented research is genuine and extensive, but **a documented repository is not an integration**. The project's trading capabilities are first-party code.
