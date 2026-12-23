# STRATEGY_CATALOG.md

Audit date: 2026-12-18. This file tracks the strategy catalog inventory.

## 1. QuantDinger public strategy library

- URL: https://www.quantdinger.com/strategies/index.html
- Reported catalog size: 205 Python strategies (BTC/USDT perpetual markets).
- Categories: Breakout, Trend, Reversal, Volume, Momentum, Other.
- Status: **NOT ACCESSED / NOT IMPORTED**. The catalog was not fetched or scraped in this environment. The requirement forbids automated unauthorized source extraction, and no official API/export was available. No strategy was copied.
- Adapter: the unified `engine/alpha/strategy_registry.py` is the catalog adapter target. A future catalog adapter should read official catalog data only and register each strategy with full provenance.

## 2. Market Lab

- Repo: https://github.com/heysanjeevv/market-lab (MIT).
- Reported: 23 swing strategies.
- Status: **NOT CLONED**. Repo not present locally. Not imported.

## 3. PyneCore strategies

- Repo: https://github.com/theonetrade/pynecore-strategies (MIT per repo).
- Reported: 449 strategies, 471 indicators, 85 Pine libraries.
- Status: **NOT CLONED**. Per-script license must be checked (parent MIT does not override original Pine publication rights).

## 4. Options Strategy Radar

- Repo: https://github.com/85599/options-strategy-radar.
- License: **NO LICENSE FILE VISIBLE**. Source must NOT be copied without permission. Only independent financial math is permitted.
- Status: **NOT COPIED**. Features assessed conceptually only.

## 5. QLib / TradingAgents / Awesome Trading Agents

- QLib (microsoft/qlib, MIT): NOT CLONED.
- TradingAgents (TauricResearch/TradingAgents, Apache-2.0): NOT CLONED.
- awesome-trading-agents (LLMQuant/awesome-trading-agents): research directory only; NOT CLONED.
  - paperswithbacktest/pwb-alphaevolve, HammerGPT/Hyper-Alpha-Arena: to verify before any use.

## 6. Unified registry

Implemented: `engine/alpha/strategy_registry.py` with strategy families, provenance metadata, lifecycle states, duplicate detection, filtering, adaptation, and separate live-eligibility control. Tested: `engine/tests/test_strategy_registry.py` (8/8).

## 7. Honest status

Inventory of external catalogs: **NOT COMPLETE** (network/source access not available; cannot fabricate 205 entries). Registry infrastructure: **IMPLEMENTED, TESTED**.
