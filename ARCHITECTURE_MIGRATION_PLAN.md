# ARCHITECTURE_MIGRATION_PLAN.md

Audit date: 2026-12-18. Controlled integration of QuantDinger into Alpha OS.

## Decision

Use QuantDinger as the **library/research source** (strategies, indicators, factors, evolution, MCP) and keep Alpha OS as the **Indian-market application** (Next.js UI, owner auth, risk firewall, paper trading, agent office, Indian costs). Do not merge codebases blindly and do not create a second dashboard or a second risk/paper engine.

Why not swap the whole stack: QuantDinger is Flask + own DB/frontend and has no India market support; Alpha OS already has verified Indian risk/paper/backtest and a working secured UI. A sidecar/adapter boundary preserves both.

## Boundaries

```
vendor/quantdinger          (upstream, untouched; Apache-2.0)
   │  adapters (read/parse/CLI/API)
   ▼
engine/alpha/quantdinger_adapter.py  → StrategyRegistry (DISCOVERED + provenance)
engine/alpha/india_market.py         → calendar/session/contracts/cost reuse
engine/alpha/mcp_registry.py         → QD MCP tools (READ-only default)
alpha_indicator_intelligence/        → indicator catalog + validation
alpha_strategy_intelligence/         → ML research (features/labels/models/regime)
   │
   ▼
Alpha OS Next.js API + UI (existing)
```

## Phases

| Phase | Scope | Status |
|---|---|---|
| 0 | Audit both projects, clone QuantDinger, license/integration docs | DONE |
| 1 | Library adapter: register 205 strategies/444 indicators with provenance; MCP tool count 80 | DONE (adapter + tests) |
| 2 | Indian market module: sessions, calendar, symbol mapping, contract validation, expiry, charges reuse, margin estimate | DONE (module + tests) |
| 3 | Strategy adaptation: convert selected strategies to NSE and validate | PARTIAL (adapt descriptor; runtime not executed) |
| 4 | Indicator staging + validation | PARTIAL (parse + native validation; staging import pending) |
| 5 | MCP connector live (quantdinger-mcp) | BLOCKED: package not installed, no base URL/token |
| 6 | Factor Lab / Strategy Evolution reuse | BLOCKED until sidecar or API availability; no duplicate engine built |
| 7 | ML + options + agents wiring | EXISTING Alpha OS modules; connection pending |
| 8 | Frontend Sync Center | EXISTING (`/repo-sync` + `/api/sync`) |
| 9 | Testing + status | DONE for this slice |

## Migration rules

- No deletions of Alpha OS features.
- Upstream commit pinned (`b46e6a3e…`).
- Indian adaptations live in Alpha OS code; originals untouched.
- Live trading stays disabled; paper default remains ₹ configurable from existing settings.
