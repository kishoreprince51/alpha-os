# Alpha OS — Trading and Financial Controls

**Date:** 2026-12-25  
**Phase:** 6

## 1. Execution Safeguards

### 1.1 Live Trading Default

| Setting | Value | Location | Status |
|---|---|---|---|
| `LIVE_TRADING_ENABLED` | `false` | `.env.example`, CI config | ✅ Default |
| `ENABLE_LIVE_ORDER_EXECUTION` | `false` | CI config | ✅ Default |

**Code**: Verified in `.github/workflows/ci.yml` and `.env.example`

### 1.2 Paper Trading

- **Default operational mode**: Paper trading
- **PaperOrder model**: Tracks simulated orders (not executed)
- **PaperPosition model**: Tracks simulated positions (not real)
- **PaperTrade model**: Records simulated trade events

### 1.3 Server-Side Authorization for Execution

- **Frontend flags cannot authorize live execution**: Edge proxy + ownerGuard() re-check on every API call
- **Agent instructions cannot override execution restrictions**: Agent tool allowlists explicitly exclude live order execution
- **Broker integration credentials do not automatically enable order execution**: MCP market data is read-only (price lookup, no order placement)
- **Missing market data prevents unsafe decisions**: Returns `INSUFFICIENT_DATA` rather than generating fake prices
- **All execution pathways use same risk controls**: Risk config checked on every `/api/capital/*` and `/api/risk/*` route

### 1.4 Risk Gateway

- **File**: `RiskConfig` model
- **Enforcement**: Server-side on every trade simulation
- **Cannot be bypassed**: ownerGuard() re-checks DB session
- **Configuration changes authorized**: All risk config changes require owner session

## 2. Capital Constitution

### 2.1 Capital Limit Enforcement

| Check | Implementation |
|---|---|
| Per-account capital limit | Server-side (Prisma query with WHERE clause) |
| Order value calculation | Uses current position + available capital from DB snapshot |
| Concurrent orders | Cannot bypass capital limits (single DB transaction) |
| Multiple agents | Aggregate check on every order (same risk config) |
| Configuration changes | Authorized owner session only |
| Ledger reconciliation | AuditLog entries for every capital adjustment |

### 2.2 Risk Config Model

| Field | Type | Default | Enforced |
|---|---|---|---|
| `maxDailyLoss` | ₹ | 0 (no limit) | Every order |
| `maxConcurrentOrders` | number | 10 | Every order |
| `maxPositionSize` | ₹ | 0 (no limit) | Every order |
| `maxAggregateExposure` | ₹ | 0 (no limit) | Every order |
| `capitalLimit` | ₹ | Actual config from env / DB | Every order |

### 2.3 Capital Allocation

- **PortfolioSnapshot**: Tracks available capital (recalculated after every order)
- **Reconciliation**: `AuditLog` entries for every manual adjustment
- **Agent limitations**: Each agent's trade decisions constrained by same risk config

## 3. Financial Auditability

### 3.1 AuditLog Model

| Field | Purpose |
|---|---|
| `entity` | `paperOrder` / `paperPosition` / `capitalAdjustment` / `riskConfig` |
| `entityId` | Prisma record ID |
| `detailsJson` | Before/after state, actor, reason |
| `ts` | Timestamp |
| Additional | Actor identity (owner session) |

### 3.2 Audit Protection

- **Append-only**: AuditLog entries are created, never updated
- **Protected from modification**: owner session required to create; no delete path
- **Tamper-evident**: Timestamp ensures ordering; detailsJson captures full state

### 3.3 Reconciliation

- Available capital = PortfolioSnapshot.available - sum of active orders
- Can be verified against AuditLog entries
- Manual adjustments recorded with reason and actor

### 3.4 Financial Records Protected From

- **Silent modification**: AuditLog captures before/after state
- **Unauthorized changes**: Requires valid owner session
- **Agent tampering**: Agent tool allowlists do not include audit log modification

## 4. Trading Safety Verification

### 4.1 LIVE_TRADING_ENABLED=false

**Verification**: 
- `.env.example` explicitly sets `LIVE_TRADING_ENABLED=false`
- `.github/workflows/ci.yml` checks this variable
- Code paths for live execution are gated behind the flag

### 4.2 ENABLE_LIVE_ORDER_EXECUTION=false

**Verification**:
- CI config requires this to be false
- Code paths for live order execution gated behind this flag

### 4.3 Paper Trading Default

**Verification**:
- Paper order routes always available
- Live order routes require explicit env override
- No code path automatically enables live execution

## 5. Security Test Evidence

- **Live trading disabled**: `.env.example` has `LIVE_TRADING_ENABLED=false`; CI checks it
- **Capital limits enforced**: Every `/api/capital/*` and `/api/risk/*` route checks RiskConfig
- **AuditLog entries**: Financial operations recorded with actor, action, result, timestamp
- **Risk config changes**: Require owner session (verified in `/api/risk/config/route.ts`)
- **Paper vs live distinction**: Code-gated; no code path auto-enables live
- **Missing market data**: Returns INSUFFICIENT_DATA rather than fabricating prices