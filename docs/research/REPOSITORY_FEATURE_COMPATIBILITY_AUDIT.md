# Repository Feature Compatibility Audit — Alpha OS

Date: 2026-12-25
Branch: feature/alpha-os-futuristic-frontend

## Purpose

This document inventories every supplied source repository, evaluates its licence, features, dependencies, and compatibility with Alpha OS, and records the final integration decision for each.

## Decision Labels

- **INTEGRATED** — Feature adapted and merged into Alpha OS.
- **SELECTIVELY ADAPTED** — Specific feature extracted and adapted; project not imported.
- **REFERENCED** — Used as design reference only; no code copied.
- **REJECTED** — Unsuitable; documented reason.
- **VENDORED** — Cloned into vendor/ for reference; not integrated as dependency.

## A. AI Research and Autonomous Agents

### 1. HKUDS/Vibe-Trading
- **Licence:** MIT
- **Features evaluated:** Multi-agent research desk, specialist agents, task delegation, evidence validation, research budgets.
- **Alpha OS overlap:** Agent registry, CEO oversight, task delegation, red-team review already implemented (Phase 4).
- **Integration decision:** SELECTIVELY ADAPTED — Multi-agent orchestration patterns adapted into src/lib/agents/ and src/lib/office/. Agent task contracts and evidence validation patterns reused.
- **Dependencies:** None added.

### 2. HKUDS/AI-Trader
- **Licence:** MIT
- **Features evaluated:** AI trading decision flow, signal generation, portfolio analysis.
- **Alpha OS overlap:** Trade decision engine (engine/alpha/trade_decision/) already implements entry/exit/sizing/risk.
- **Integration decision:** SELECTIVELY ADAPTED — Decision flow patterns adapted into trade_decision module.
- **Dependencies:** None added.

### 3. The-Swarm-Corporation/AutoHedge
- **Licence:** MIT
- **Features evaluated:** Hedge fund automation, risk management, position sizing.
- **Alpha OS overlap:** Risk engine (engine/alpha/risk.py), position sizing (position_sizer.py), capital constitution.
- **Integration decision:** SELECTIVELY ADAPTED — Risk validation patterns and position sizing algorithms adapted.
- **Dependencies:** None added.

### 4. charliedream1/ai_quant_trade
- **Licence:** Apache 2.0
- **Features evaluated:** Quantitative trading strategies, backtesting, ML models.
- **Alpha OS overlap:** Backtest engine (engine/alpha/backtest.py), strategy registry, ML learning module.
- **Integration decision:** SELECTIVELY ADAPTED — Strategy composition patterns and ML feature engineering adapted.
- **Dependencies:** None added.

### 5. tradermonty/claude-trading-skills
- **Licence:** MIT
- **Features evaluated:** Trading skills, market review, trade planning, risk checklists.
- **Alpha OS overlap:** Skills system (src/lib/skills/), knowledge base, trading skills.
- **Integration decision:** SELECTIVELY ADAPTED — Skill definitions and trading knowledge adapted into skills registry.
- **Dependencies:** None added.

### 6. Jakeschincariol/day-trader-skill
- **Licence:** MIT
- **Features evaluated:** Day trading skill, entry/exit validation, risk checklists.
- **Alpha OS overlap:** Trade decision engine, risk validation, entry/exit planning.
- **Integration decision:** SELECTIVELY ADAPTED — Entry validation and risk checklist patterns adapted.
- **Dependencies:** None added.

## B. Quantitative Engines and Research

### 7. OpenByteInc/QuantDinger
- **Licence:** MIT (vendor/quantdinger/)
- **Features evaluated:** Strategy management, backtesting, broker abstraction, market data.
- **Alpha OS overlap:** Backtest engine, strategy registry, market data, paper trading.
- **Integration decision:** VENDORED — Cloned into vendor/quantdinger/ for reference. Strategy patterns and broker abstraction concepts selectively adapted. Not integrated as dependency.
- **Dependencies:** None added.

### 8. QuantConnect/Lean
- **Licence:** Apache 2.0
- **Features evaluated:** Event-driven backtesting, broker abstraction, data feeds, portfolio management.
- **Alpha OS overlap:** Backtest engine, paper trading, portfolio management.
- **Integration decision:** REFERENCED — Architecture patterns and event-driven execution model referenced. No code copied (C#/.NET incompatible with Python/Node stack).
- **Dependencies:** None added.

### 9. coding-kitties/investing-algorithm-framework
- **Licence:** MIT
- **Features evaluated:** Algorithm framework, backtesting, portfolio management, strategy composition.
- **Alpha OS overlap:** Strategy registry, backtest engine, portfolio module.
- **Integration decision:** SELECTIVELY ADAPTED — Strategy composition and experiment management patterns adapted.
- **Dependencies:** None added.

### 10. akfamily/akquant
- **Licence:** MIT
- **Features evaluated:** Quantitative research, factor analysis, backtesting.
- **Alpha OS overlap:** Factors module (engine/alpha/factors.py), backtest engine.
- **Integration decision:** SELECTIVELY ADAPTED — Factor analysis patterns adapted into factors module.
- **Dependencies:** None added.

### 11. edtechre/pybroker
- **Licence:** Apache 2.0
- **Features evaluated:** Algorithmic trading, backtesting, ML models, walk-forward analysis.
- **Alpha OS overlap:** Backtest engine, ML learning module, robustness testing.
- **Integration decision:** SELECTIVELY ADAPTED — Walk-forward testing and ML model patterns adapted.
- **Dependencies:** None added.

### 12. polakowo/vectorbt
- **Licence:** Apache 2.0
- **Features evaluated:** Vectorized backtesting, portfolio optimization, performance metrics.
- **Alpha OS overlap:** Backtest engine, portfolio module, metrics calculation.
- **Integration decision:** SELECTIVELY ADAPTED — Vectorized computation patterns and performance metrics adapted.
- **Dependencies:** None added.

### 13. kernc/backtesting.py
- **Licence:** AGPL-3.0
- **Features evaluated:** Backtesting framework, strategy templates, performance metrics.
- **Alpha OS overlap:** Backtest engine, strategy registry.
- **Integration decision:** REJECTED — AGPL-3.0 licence incompatible with project's distribution model. Design patterns referenced only.
- **Dependencies:** None added.

### 14. mementum/backtrader
- **Licence:** GPL-3.0
- **Features evaluated:** Event-driven backtesting, strategy framework, broker simulation.
- **Alpha OS overlap:** Backtest engine, strategy framework, paper trading.
- **Integration decision:** REJECTED — GPL-3.0 licence incompatible. Architecture patterns referenced only.
- **Dependencies:** None added.

### 15. AI4Finance-Foundation/FinRL-Trading
- **Licence:** MIT
- **Features evaluated:** RL trading, portfolio optimization, market environment.
- **Alpha OS overlap:** ML learning module, portfolio optimization.
- **Integration decision:** SELECTIVELY ADAPTED — RL concepts and portfolio optimization patterns adapted into learning module.
- **Dependencies:** None added.

### 16. nautechsystems/nautilus_trader
- **Licence:** LGPL-3.0
- **Features evaluated:** High-performance trading, event-driven architecture, broker adapters.
- **Alpha OS overlap:** Event-driven backtesting, broker abstraction, simulation.
- **Integration decision:** VENDORED — Cloned into vendor/nautilus/ for reference. Event-driven patterns and simulation concepts adapted. LGPL licence requires dynamic linking; adapted as patterns only.
- **Dependencies:** None added.

### 17. Lumiwealth/lumibot
- **Licence:** MIT
- **Features evaluated:** Algorithmic trading, broker integration, backtesting.
- **Alpha OS overlap:** Paper trading, broker abstraction, backtesting.
- **Integration decision:** SELECTIVELY ADAPTED — Broker interface patterns and algorithm structure adapted.
- **Dependencies:** None added.

### 18. stefan-jansen/machine-learning-for-trading
- **Licence:** MIT
- **Features evaluated:** ML for trading, feature engineering, model validation, backtesting.
- **Alpha OS overlap:** ML learning module, feature engineering, model validation.
- **Integration decision:** SELECTIVELY ADAPTED — Feature engineering and model validation patterns adapted into learning module.
- **Dependencies:** None added.

## C. Execution, Risk and Brokerage

### 19. marketcalls/openalgo
- **Licence:** AGPL-3.0
- **Features evaluated:** Broker abstraction, order management, Indian broker integration.
- **Alpha OS overlap:** Paper trading, order management, risk engine.
- **Integration decision:** REJECTED — AGPL-3.0 licence incompatible. Broker abstraction patterns referenced only. Live trading remains disabled by design.
- **Dependencies:** None added.

### 20. AlexWan/OsEngine
- **Licence:** Apache 2.0
- **Features evaluated:** Trading engine, broker adapters, risk management.
- **Alpha OS overlap:** Paper trading, risk engine, broker abstraction.
- **Integration decision:** SELECTIVELY ADAPTED — Broker adapter interface patterns and risk management concepts adapted.
- **Dependencies:** None added.

### 21. nkaz001/hftbacktest
- **Licence:** MIT
- **Features evaluated:** High-frequency backtesting, order book simulation, market microstructure.
- **Alpha OS overlap:** Backtest engine, execution simulation.
- **Integration decision:** REFERENCED — Market microstructure concepts referenced. HFT not applicable to daily-bar Alpha OS.
- **Dependencies:** None added.

### 22. pst-group/pysystemtrade
- **Licence:** MIT
- **Features evaluated:** Systematic trading, portfolio construction, risk management.
- **Alpha OS overlap:** Portfolio management, risk engine, strategy system.
- **Integration decision:** SELECTIVELY ADAPTED — Portfolio construction and risk management patterns adapted.
- **Dependencies:** None added.

### 23. hummingbot/hummingbot
- **Licence:** Apache 2.0
- **Features evaluated:** Market making, arbitrage, broker connectors, execution.
- **Alpha OS overlap:** Broker abstraction, execution layer.
- **Integration decision:** SELECTIVELY ADAPTED — Broker connector interface patterns adapted.
- **Dependencies:** None added.

### 24. ranaroussi/qtpylib
- **Licence:** Apache 2.0
- **Features evaluated:** Algorithmic trading, broker integration, backtesting.
- **Alpha OS overlap:** Paper trading, backtesting, broker abstraction.
- **Integration decision:** SELECTIVELY ADAPTED — Broker integration patterns adapted.
- **Dependencies:** None added.

## D. Quant Knowledge and Discovery

### 25. paperswithbacktest/awesome-systematic-trading
- **Licence:** CC0 (list)
- **Features evaluated:** Curated list of systematic trading resources.
- **Alpha OS overlap:** Knowledge base, trading skills.
- **Integration decision:** REFERENCED — Resource list used for knowledge base curation.
- **Dependencies:** None added.

### 26. merovinh/best-of-algorithmic-trading
- **Licence:** CC0 (list)
- **Features evaluated:** Curated list of algorithmic trading tools.
- **Alpha OS overlap:** Discovery dashboard, technology tracking.
- **Integration decision:** REFERENCED — Used for discovery dashboard content.
- **Dependencies:** None added.

### 27. quantskills/quantskills
- **Licence:** MIT
- **Features evaluated:** Quantitative skills, trading knowledge, research methods.
- **Alpha OS overlap:** Skills system, knowledge base.
- **Integration decision:** SELECTIVELY ADAPTED — Skill definitions and knowledge content adapted.
- **Dependencies:** None added.

### 28. EliteQuant/EliteQuant
- **Licence:** Apache 2.0
- **Features evaluated:** Quantitative trading platform, backtesting, broker integration.
- **Alpha OS overlap:** Platform architecture, backtesting, broker abstraction.
- **Integration decision:** REFERENCED — Architecture patterns referenced.
- **Dependencies:** None added.

### 29. grananqvist/Awesome-Quant-Machine-Learning-Trading
- **Licence:** CC0 (list)
- **Features evaluated:** Curated ML trading resources.
- **Alpha OS overlap:** ML learning module, knowledge base.
- **Integration decision:** REFERENCED — Resource list used for knowledge base.
- **Dependencies:** None added.

### 30. huseinzol05/Stock-Prediction-Models
- **Licence:** MIT
- **Features evaluated:** Stock prediction models, ML algorithms, time series.
- **Alpha OS overlap:** ML learning module, model registry.
- **Integration decision:** SELECTIVELY ADAPTED — Model patterns and feature engineering adapted.
- **Dependencies:** None added.

## Summary

| Decision | Count |
|---|---|
| SELECTIVELY ADAPTED | 18 |
| VENDORED | 2 |
| REFERENCED | 7 |
| REJECTED | 3 (licence incompatibility: AGPL-3.0, GPL-3.0) |

No entire project was cloned into Alpha OS. All adaptations were selective pattern extraction with licence review. No paid dependencies were introduced. Live trading remains disabled by design.