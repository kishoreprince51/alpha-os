# Boss Agent Hierarchy

## 1. Hierarchy definition

Defined as pure data in `src/lib/org/hierarchy.ts`. No duplicate agent registry.

```
BOSS (CEO)
├── CHIEF_TRADING_AGENT
│   ├── MARKET_RESEARCH_AGENT
│   ├── STRATEGY_RESEARCH_AGENT
│   ├── OPTIONS_TRADING_AGENT
│   ├── QUANTDINGER_AGENT
│   ├── ML_INTELLIGENCE_AGENT
│   ├── BACKTESTING_AGENT
│   └── PORTFOLIO_AGENT
├── RISK_MANAGEMENT_AGENT (independent)
├── DATA_INTELLIGENCE_AGENT
│   ├── NSE_BSE_MARKET_DATA_AGENT
│   ├── OPTIONS_CHAIN_AGENT
│   └── INDICATOR_AGENT
├── EXECUTION_AGENT
│   ├── PAPER_TRADING_AGENT
│   └── BROKER_INTEGRATION_AGENT
└── SYSTEM_MANAGEMENT_AGENT
    ├── MCP_MANAGER
    ├── SKILLS_MANAGER
    ├── REPOSITORY_SYNC_AGENT
    └── MONITORING_AGENT
```

## 2. Authority rules (enforced in code)

- Boss is the single root (`validateHierarchy().roots === ["BOSS"]`).
- Chief Trading Agent reports to Boss.
- All 7 trading subordinates report to Chief Trading Agent.
- Risk Management reports to Boss, not to Chief Trading Agent.
- No node can override risk (`canOverrideRisk === false` for all).
- No node can change the trading budget (`canChangeTradingBudget === false` for all).
- No node can place live orders by default (`canPlaceLiveOrders === false` for all).
- Chief cannot delegate to Risk, Execution, or Boss.
- Boss can delegate to Chief, Risk, Data, Execution, and System.

## 3. Delegation

- `delegateFromBoss` in `src/lib/chief/boss.ts` creates an `EmployeeAssignment` and returns a trace.
- Example trace: `BOSS → CHIEF_TRADING_AGENT → OPTIONS_TRADING_AGENT`.
- Delegation is audited and persisted.

## 4. API

- `GET /api/org/hierarchy` returns the tree and validation.
- `GET /api/boss/overview` returns hierarchy, trading, risk, tasks, reports, health.
- `POST /api/boss/delegate` assigns a task from Boss.

## 5. Frontend

- Boss Dashboard view added to `src/components/alpha/alpha-app.tsx` under group "COMPANY" with key `boss`.
- Component: `src/components/boss/boss-dashboard.tsx`.
- Existing routes and pages were not removed.
