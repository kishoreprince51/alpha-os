# SKILLS_INDEX.md — Alpha OS skills

Audit date: 2026-12-18.

## 1. Installed account skills (cloud)

Available on every device via Settings. Key ones relevant to Alpha OS:
- frontend-design, webapp-testing, security-review, documentation-writer, performance, better-auth-best-practices, verification-before-completion, writing-plans, executing-plans, test-driven-development, systematic-debugging, nodejs-backend-patterns, python-testing-patterns, python-performance-optimization, requesting-code-review, web-design-guidelines, brainstorming, gravitas, ponytail family, agent-browser, reverse-engineer-anything, find-skills, improve-codebase-architecture, extract-design-system, tailwind-design-system, prd-creator, roo-* skills, onyx-* skills, merge-dependabot-prs, feature-map, evals-context.

## 2. Local skills (~/.agents/skills)

- browser-use
- context7-mcp
- reverse-engineer-anything

## 3. Project trading-memory skills (trading-memory/*/SKILL.md)

- breakout-trading
- execution-quality
- liquidity-analysis
- market-regime-analysis
- mean-reversion
- options-risk-management
- portfolio-risk
- position-sizing
- post-trade-review
- stop-loss-management
- take-profit-management

## 4. Project skill system (src/lib/skills/*)

Alpha OS has its own skill manager: discovery, registry, evaluation, assignment, gaps, audit, taxonomy. Docs: docs/SKILLS_MANAGER_*.md, docs/SKILLS_UPGRADE_*.md, docs/EMPLOYEE_SKILLS_AUDIT.md.

## 5. Required custom skills (per master prompt)

Created under `.agents/skills/` (18 specialist skills):
strategy-catalog-ingestion, strategy-source-license-audit, quantdinger-strategy-library, quantdinger-strategy-v2-porting, market-lab-strategy-integration, pynecore-strategy-integration, nse-strategy-adaptation, ml-strategy-research, financial-feature-engineering, strategy-meta-labeling, market-regime-detection, factor-discovery-and-validation, strategy-evolution, walk-forward-and-purged-validation, model-registry-and-drift, strategy-diversification, options-strategy-validation, backtest-cost-modeling.

Still to be created later (from the earlier master prompt):
alpha-repo-audit, alpha-architecture, quantdinger-integration, india-market-data, market-data-compliance, market-data-quality, openbb-provider-development, qlib-research, tradingagents-integration, options-quant-engine, greeks-validation, implied-volatility-engine, indian-market-microstructure, smart-money-analysis, quant-strategy-development, strategy-backtesting, backtest-integrity, walk-forward-validation, monte-carlo-validation, trading-risk-control, indian-broker-adapter, broker-reconciliation, paper-trading-engine, agent-trading-safety, agent-orchestration, ollama-model-routing, llm-cost-optimization, trading-dashboard-design, telegram-integration, financial-api-security, alpha-e2e-testing, integration-license-audit, dependency-security-audit, production-readiness-review, financial-audit-logging.

## 6. Rule

Inspect installed skills and versions before installing duplicates. Use existing skills before adding new ones. Create project-specific skills under `.agents/skills/` only when missing.
