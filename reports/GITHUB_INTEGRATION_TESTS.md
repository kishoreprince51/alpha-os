# 04 — GITHUB INTEGRATION TESTS

**Executed:** 2026-12-06. **Method:** GitHub REST API metadata for all 52 named repositories; repository-wide dependency/source search; licence and archive review.

**Result:** 52/52 repositories exist (HTTP 200). **0/52 are integrated.** No clone or arbitrary code execution was performed. Every row is therefore `NOT_INTEGRATED`; classifications such as `FULL_INTEGRATION`, `ADAPTER_INTEGRATION`, `CODE_REUSED` do not apply to any repository.

**Test definition used:** an integration passes only if the application (a) declares the dependency or vendors the code, (b) imports and calls it at runtime, and (c) has an executable test proving the call path. None of the 52 satisfies (a).

### Runtime dependency evidence

```
$ grep -riE "backtrader|vectorbt|nautilus|rqalpha|backtesting\.py|pybroker|openalgo|hummingbot|finrl|lean|quantconnect|jesse|hftbacktest|pysystemtrade|akquant|qtpylib|tradinggym|elitequant|vibe-trading|autohedge|ai_quant_trade|quantdinger|cloddsbot|trump2cash" \
    --include=*.ts --include=*.py --include=*.json --exclude-dir=node_modules --exclude-dir=.next .
→ no dependency or import matches
```

`engine/requirements.txt`: numpy, pandas, scikit-learn, xgboost, scipy, pytest, fastapi, uvicorn.
`package.json`: Next/React/Prisma/Radix/UI/sharp/docx only.

### Full repository table

| # | Repository | Exists | Lang | License | Archived | Last push | Classification | Runtime integration |
|---|---|---|---|---|---|---|---|---|
| 1 | `mementum/backtrader` | HTTP 200 | Python | GPL-3.0 | no | 2024-08-19 | NOT_INTEGRATED | none (no import/dependency) |
| 2 | `ricequant/rqalpha` | HTTP 200 | Python | NOASSERTION | no | 2026-10-28 | NOT_INTEGRATED | none (no import/dependency) |
| 3 | `jesse-ai/jesse` | HTTP 200 | Python | MIT | no | 2026-12-03 | NOT_INTEGRATED | none (no import/dependency) |
| 4 | `kernc/backtesting.py` | HTTP 200 | Python | AGPL-3.0 | no | 2026-08-05 | NOT_INTEGRATED | none (no import/dependency) |
| 5 | `polakowo/vectorbt` | HTTP 200 | Python | NOASSERTION | no | 2026-11-28 | NOT_INTEGRATED | none (no import/dependency) |
| 6 | `QuantConnect/Lean` | HTTP 200 | C# | Apache-2.0 | no | 2026-12-05 | NOT_INTEGRATED | none (no import/dependency) |
| 7 | `nautechsystems/nautilus_trader` | HTTP 200 | Rust | LGPL-3.0 | no | 2026-12-06 | NOT_INTEGRATED | none (no import/dependency) |
| 8 | `nkaz001/hftbacktest` | HTTP 200 | Rust | MIT | no | 2025-12-23 | NOT_INTEGRATED | none (no import/dependency) |
| 9 | `edtechre/pybroker` | HTTP 200 | Python | NOASSERTION | no | 2026-12-06 | NOT_INTEGRATED | none (no import/dependency) |
| 10 | `pst-group/pysystemtrade` | HTTP 200 | Python | GPL-3.0 | no | 2026-11-02 | NOT_INTEGRATED | none (no import/dependency) |
| 11 | `akfamily/akquant` | HTTP 200 | Python | MIT | no | 2026-12-06 | NOT_INTEGRATED | none (no import/dependency) |
| 12 | `ranaroussi/qtpylib` | HTTP 200 | Python | Apache-2.0 | no | 2026-12-03 | NOT_INTEGRATED | none (no import/dependency) |
| 13 | `coding-kitties/investing-algorithm-framework` | HTTP 200 | Python | Apache-2.0 | no | 2026-12-03 | NOT_INTEGRATED | none (no import/dependency) |
| 14 | `AlexWan/OsEngine` | HTTP 200 | C# | NOASSERTION | no | 2026-12-06 | NOT_INTEGRATED | none (no import/dependency) |
| 15 | `Yvictor/TradingGym` | HTTP 200 | Python | MIT | no | 2024-02-11 | NOT_INTEGRATED | none (no import/dependency) |
| 16 | `EliteQuant/EliteQuant` | HTTP 200 | — | Apache-2.0 | no | 2024-06-15 | NOT_INTEGRATED | none (no import/dependency) |
| 17 | `HKUDS/Vibe-Trading` | HTTP 200 | Python | MIT | no | 2026-12-06 | NOT_INTEGRATED | none (no import/dependency) |
| 18 | `The-Swarm-Corporation/AutoHedge` | HTTP 200 | Python | MIT | no | 2026-05-11 | NOT_INTEGRATED | none (no import/dependency) |
| 19 | `charliedream1/ai_quant_trade` | HTTP 200 | Python | Apache-2.0 | no | 2026-12-05 | NOT_INTEGRATED | none (no import/dependency) |
| 20 | `HKUDS/AI-Trader` | HTTP 200 | Python | NONE | no | 2026-06-11 | NOT_INTEGRATED | none (no import/dependency) |
| 21 | `OpenByteInc/QuantDinger` | HTTP 200 | Python | Apache-2.0 | no | 2026-12-04 | NOT_INTEGRATED | none (no import/dependency) |
| 22 | `alsk1992/CloddsBot` | HTTP 200 | TypeScript | MIT | no | 2026-11-13 | NOT_INTEGRATED | none (no import/dependency) |
| 23 | `AI4Finance-Foundation/FinRL-Trading` | HTTP 200 | Python | Apache-2.0 | no | 2026-09-18 | NOT_INTEGRATED | none (no import/dependency) |
| 24 | `maxbbraun/trump2cash` | HTTP 200 | Python | MIT | YES | 2023-05-23 | NOT_INTEGRATED | none (no import/dependency) |
| 25 | `Jon-Becker/prediction-market-analysis` | HTTP 200 | Python | MIT | no | 2026-10-29 | NOT_INTEGRATED | none (no import/dependency) |
| 26 | `tradermonty/claude-trading-skills` | HTTP 200 | Python | MIT | no | 2026-12-06 | NOT_INTEGRATED | none (no import/dependency) |
| 27 | `Jakeschincariol/day-trader-skill` | HTTP 200 | Python | MIT | no | 2026-10-20 | NOT_INTEGRATED | none (no import/dependency) |
| 28 | `quantskills/quantskills` | HTTP 200 | JavaScript | NONE | no | 2026-12-06 | NOT_INTEGRATED | none (no import/dependency) |
| 29 | `paperswithbacktest/awesome-systematic-trading` | HTTP 200 | Python | NONE | no | 2026-11-21 | NOT_INTEGRATED | none (no import/dependency) |
| 30 | `cjbarber/ToolsOfTheTrade` | HTTP 200 | — | NOASSERTION | no | 2026-10-22 | NOT_INTEGRATED | none (no import/dependency) |
| 31 | `cybergeekgyan/Quant-Developers-Resources` | HTTP 200 | Python | NONE | no | 2026-09-19 | NOT_INTEGRATED | none (no import/dependency) |
| 32 | `baiwumm/daily-trending` | HTTP 200 | TypeScript | MIT | no | 2026-12-06 | NOT_INTEGRATED | none (no import/dependency) |
| 33 | `huchenme/github-trending-api` | HTTP 200 | JavaScript | MIT | no | 2023-01-06 | NOT_INTEGRATED | none (no import/dependency) |
| 34 | `mbadry1/Trending-Deep-Learning` | HTTP 200 | Python | MIT | no | 2020-02-02 | NOT_INTEGRATED | none (no import/dependency) |
| 35 | `vitalets/github-trending-repos` | HTTP 200 | HTML | NONE | no | 2026-10-11 | NOT_INTEGRATED | none (no import/dependency) |
| 36 | `huseinzol05/Stock-Prediction-Models` | HTTP 200 | Jupyter Notebook | Apache-2.0 | YES | 2023-04-16 | NOT_INTEGRATED | none (no import/dependency) |
| 37 | `stefan-jansen/machine-learning-for-trading` | HTTP 200 | Jupyter Notebook | MIT | no | 2026-12-04 | NOT_INTEGRATED | none (no import/dependency) |
| 38 | `grananqvist/Awesome-Quant-Machine-Learning-Trading` | HTTP 200 | — | NONE | no | 2025-05-21 | NOT_INTEGRATED | none (no import/dependency) |
| 39 | `cuemacro/finmarketpy` | HTTP 200 | Python | Apache-2.0 | no | 2026-04-16 | NOT_INTEGRATED | none (no import/dependency) |
| 40 | `nickmccullum/algorithmic-trading-python` | HTTP 200 | Jupyter Notebook | NONE | no | 2024-06-20 | NOT_INTEGRATED | none (no import/dependency) |
| 41 | `PacktPublishing/Machine-Learning-for-Algorithmic-Trading-Second-Edition_Original` | HTTP 200 | Jupyter Notebook | MIT | no | 2026-04-22 | NOT_INTEGRATED | none (no import/dependency) |
| 42 | `PacktPublishing/Python-for-Algorithmic-Trading-Cookbook` | HTTP 200 | Jupyter Notebook | MIT | no | 2026-03-02 | NOT_INTEGRATED | none (no import/dependency) |
| 43 | `hummingbot/hummingbot` | HTTP 200 | Python | Apache-2.0 | no | 2026-12-04 | NOT_INTEGRATED | none (no import/dependency) |
| 44 | `michaelgrosner/tribeca` | HTTP 200 | TypeScript | NOASSERTION | no | 2021-12-08 | NOT_INTEGRATED | none (no import/dependency) |
| 45 | `tradingstrategy-ai/trade-executor` | HTTP 200 | Jupyter Notebook | NOASSERTION | no | 2026-12-06 | NOT_INTEGRATED | none (no import/dependency) |
| 46 | `mortdeus/solana-copy-sniper-mev-trading-bot` | HTTP 200 | Rust | BSD-3-Clause | no | 2026-11-16 | NOT_INTEGRATED | none (no import/dependency) |
| 47 | `Roibal/Cryptocurrency-Trading-Bots-Python-Beginner-Advance` | HTTP 200 | Python | MIT | no | 2023-06-26 | NOT_INTEGRATED | none (no import/dependency) |
| 48 | `marketcalls/openalgo` | HTTP 200 | Python | AGPL-3.0 | no | 2026-12-06 | NOT_INTEGRATED | none (no import/dependency) |
| 49 | `merovinh/best-of-algorithmic-trading` | HTTP 200 | — | CC-BY-SA-4.0 | no | 2026-12-04 | NOT_INTEGRATED | none (no import/dependency) |
| 50 | `joelowj/awesome-algorithmic-trading` | HTTP 200 | — | NONE | no | 2019-05-21 | NOT_INTEGRATED | none (no import/dependency) |
| 51 | `zslucky/algorithmic_trading_book` | HTTP 200 | Python | NONE | no | 2024-06-17 | NOT_INTEGRATED | none (no import/dependency) |
| 52 | `torreyleonard/algotrader` | HTTP 200 | JavaScript | Apache-2.0 | no | 2022-12-29 | NOT_INTEGRATED | none (no import/dependency) |