# Alpha OS — Authorization and Tenant Isolation

**Date:** 2026-12-25  
**Phase:** 6

## 1. Current Operating Model

Alpha OS is a **single-owner application**. There is no multi-user registration, no tenant isolation, and no role-based access control beyond the owner/admin distinction.

### Operating model classification

| Capability | Status |
|---|---|
| Owner account (singleton) | ✅ Implemented |
| Multi-user registration | ❌ Not implemented |
| Role-based access control | ❌ Not implemented (owner-only) |
| Tenant isolation | ❌ Not applicable (single owner) |
| Agent identities | ✅ Implemented (17 agents with distinct roles) |
| Agent tool permissions | ✅ Implemented (per-agent allowlists) |

### Justification for NOT APPLICABLE tenant isolation

The application is designed as a personal research and paper-trading tool for a single owner. All API routes are protected by `ownerGuard()` which verifies the owner's session. There is no concept of "another user" whose data could be accessed. Multi-tenant isolation is therefore not applicable to the current architecture.

If multi-user functionality is introduced in the future, this document must be updated and tenant isolation controls implemented before deployment.

## 2. Server-Side Authorization

### 2.1 Edge Proxy Gate

**File**: `src/proxy.ts`

- All `/api/*` routes require a valid session cookie (except public allowlist)
- Public paths: `/login`, `/setup`, `/api/auth/*`, `/api/health`, `/api/mcp/*`
- Rate limiting applied per endpoint class
- CSRF Origin header validation on mutations

### 2.2 Route-Level Guard

**File**: `src/lib/auth.ts` → `ownerGuard()`

- Re-checks database session on every protected route
- Verifies session not revoked, not expired, within absolute cap
- Returns 401 if session invalid
- Trusted by dev bypass only in non-production + loopback

### 2.3 API Route Protection Summary

| Route Category | Protection | Count |
|---|---|---|
| `/api/auth/*` | Public (login/setup/recovery) or ownerGuard | 10 routes |
| `/api/health` | Public (intentional) | 1 route |
| `/api/mcp/*` | `mcpAuthorized()` (Bearer token or owner session or loopback) | 1 route |
| All other `/api/*` | `ownerGuard()` via requireOwner() | ~187 routes |

### 2.4 Agent Authorization

**Files**: `src/lib/agents/tool-permissions.ts`, `src/lib/agents/registry-enhanced.ts`

- 17 tools across 14 categories (market-data, analysis, portfolio, trading, research, communication, admin, etc.)
- Per-agent tool allowlists (each agent has specific permitted tools)
- Input validation via Zod schemas on all tool arguments
- Audit logging for every tool invocation
- Agents cannot grant themselves additional permissions
- Agent-generated text is not treated as authorization

## 3. Object-Level Authorization

Since the application is single-owner, there is no cross-user object access. All data belongs to the single owner. Object-level authorization is therefore not applicable.

If multi-user support is added, the following must be implemented:
- Per-user data filtering on all queries
- Row-level security in the database
- Object ownership checks on every API route
- Tenant isolation in agent memory and task history

## 4. Privileged Operations

| Operation | Authorization | Audit |
|---|---|---|
| Owner setup | Setup token (≥32 chars) + rate limit | ✅ AuthEvent |
| Password change | Owner session + password policy | ✅ AuthEvent |
| Risk config change | Owner session | ✅ AuditLog |
| Capital allocation | Owner session | ✅ AuditLog |
| Kill switch | Owner session | ✅ AuditLog |
| Agent permission change | Owner session | ✅ AuditLog |
| Data export | Owner session | ✅ AuditLog |
| Data deletion | Owner session | ✅ AuditLog |

## 5. Security Test Evidence

- **Logged-out access**: Edge proxy returns 401 for all protected `/api/*` routes without session cookie
- **Dev bypass spoofing**: `x-alpha-dev-bypass` header stripped from incoming requests; only re-added for verified loopback
- **Agent self-grant**: Tool permission checks are server-side; agents cannot call `/api/agents/tool-permissions` to grant themselves access
- **Frontend-only bypass**: All authorization enforced server-side; hiding UI buttons is not authorization

## 6. Recommendations

1. If multi-user support is introduced, implement tenant isolation before deployment.
2. Consider adding TOTP-based MFA for owner account (currently not implemented).
3. Consider adding audit log retention policy for compliance.