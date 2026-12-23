# STRATEGY_SOURCE_REGISTER.md

Audit date: 2026-12-18. Registers each external strategy source.

| Source | URL | License | Default branch / release | Cloned | Imported | Notes |
|---|---|---|---|---|---|---|
| QuantDinger strategy catalog | quantdinger.com/strategies/index.html | Per-strategy (verify each); site terms apply | live site | no | no | 205 reported BTC/USDT strategies; not fetched; do not scrape |
| Market Lab | github.com/heysanjeevv/market-lab | MIT | main, no release verified | no | no | 23 swing strategies reported |
| PyneCore strategies | github.com/theonetrade/pynecore-strategies | MIT (parent); check each Pine script | main | no | no | 449 strategies / 471 indicators / 85 libs reported |
| PyneCore skills | github.com/theonetrade/pynecore-skills | MIT | main | no | no | |
| Options Strategy Radar | github.com/85599/options-strategy-radar | NO LICENSE FILE | main | no | no | Do not copy source without permission |
| QLib | github.com/microsoft/qlib | MIT | main, v0.9.8 | no | no | |
| TradingAgents | github.com/TauricResearch/TradingAgents | Apache-2.0 | main, v1.0.3 | no | no | research subsystem only |
| awesome-trading-agents | github.com/LLMQuant/awesome-trading-agents | directory | main | no | no | research directory only |
| QuantDinger repo | github.com/OpenByteInc/QuantDinger | Apache-2.0 | main, v7.0.5 | no | no | not cloned |

## Provenance rule

Every imported strategy must store: source repository, source URL, author, commit SHA, license, attribution requirements, original market, and an immutable original-source snapshot. Adapted versions are stored separately under a new strategy ID (see `StrategyRegistry.adapt`).

## Current state

No source has been imported. The register is ready for entries once approved source access exists.
