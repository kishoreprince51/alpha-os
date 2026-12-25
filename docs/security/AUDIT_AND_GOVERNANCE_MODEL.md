# Alpha OS — Audit and Governance Model

**Date:** 2026-12-25  
**Phase:** 6

## 1. Audit Logging Architecture

### 1.1 AuthEvent Model

Logs authentication and authorization events.

| Field | Type | Description |
|---|---|---|
| `id` | String | Unique identifier |
| `ts` | DateTime | Event timestamp |
| `type` | String | Event type (e.g., `LOGIN_SUCCESS`, `RATE_LIMITED`) |
| `detail` | String | Event detail (no secrets) |
| `ip` | String? | Client IP (when available) |
| `username` | String? | Affected username (when available) |

### 1.2 AuditLog Model

Logs sensitive operations and financial events.

| Field | Type | Description |
|---|---|---|
| `id` | String | Unique identifier |
| `ts` | DateTime | Event timestamp |
| `entity` | String | Entity type (paperOrder, paperPosition, capitalAdjustment, riskConfig) |
| `entityId` | String | Prisma record ID |
| `detailsJson` | String | JSON with before/after state, actor, reason |
| `actor` | String? | Actor identity |

## 2. Audited Events

### 2.1 Authentication Events (AuthEvent)

| Event Type | Trigger | Actor |
|---|---|---|
| `LOGIN_SUCCESS` | Successful login | Owner |
| `LOGIN_FAILED` | Failed login attempt | Anonymous |
| `RATE_LIMITED` | Too many attempts | Anonymous |
| `OWNER_BOOTSTRAPPED` | First owner setup | Anonymous (with setup token) |
| `SETUP_DENIED` | Invalid setup token | Anonymous |
| `SETUP_LOCKED` | Owner already configured | Anonymous |
| `PASSWORD_CHANGED` | Password updated | Owner |
| `RECOVERY_REQUESTED` | Recovery OTP sent | Owner |
| `RECOVERY_VERIFIED` | Recovery OTP verified | Owner |
| `RECOVERY_COMPLETED` | Password reset successful | Owner |
| `SESSION_REVOKED` | Session invalidated | Owner |

### 2.2 Financial Events (AuditLog)

| Event Type | Trigger | Actor |
|---|---|---|
| `paperOrder.created` | New paper order | Owner / Agent |
| `paperOrder.filled` | Order filled | System |
| `paperPosition.opened` | New position | System |
| `paperPosition.closed` | Position closed | System |
| `capitalAdjusted` | Manual capital change | Owner |
| `riskConfig.changed` | Risk config update | Owner |
| `killSwitch.activated` | Kill switch triggered | Owner / System |

### 2.3 Agent Events (AgentTaskLog)

| Event Type | Trigger | Actor |
|---|---|---|
| `task.created` | New agent task | Owner / System |
| `task.assigned` | Task assigned to agent | System |
| `task.completed` | Task completed | Agent |
| `task.failed` | Task failed | Agent |
| `tool.invoked` | Tool called | Agent |

## 3. Governance Controls

### 3.1 Audit Record Protection

- **Append-only**: AuditLog entries are created, never updated
- **No delete path**: No API route deletes audit records
- **Owner-only access**: AuditLog readable only with owner session
- **No agent access**: Agent tool allowlists do not include audit log modification

### 3.2 Audit Record Integrity

- **Timestamp**: Server-generated, not client-controlled
- **Actor identity**: From session, not from request body
- **Details**: JSON-serialized before/after state
- **Correlation**: Entity ID links to specific record

### 3.3 Audit Record Retention

- **No automatic deletion**: AuditLog entries retained indefinitely
- **Operator-managed**: Backup and archive strategy determined by operator
- **Financial records**: Cannot be deleted without destroying audit trail

## 4. Governance Model

### 4.1 Roles

| Role | Capabilities | Limitations |
|---|---|---|
| **Owner** | Full access to all API routes, data, and configuration | Single instance; no delegation |
| **Agent** | Tool invocations per allowlist | Cannot modify permissions; cannot access audit logs |
| **System** | Automated tasks (scheduler, workers) | Runs with service account; no owner session |

### 4.2 Change Authorization

| Change Type | Authorization Required |
|---|---|
| Password change | Owner session + password policy |
| Risk config change | Owner session |
| Capital adjustment | Owner session |
| Agent permission change | Owner session |
| Data export | Owner session |
| Data deletion | Owner session |
| Kill switch | Owner session |
| Owner setup | Setup token + rate limit |

### 4.3 Privileged Administrators

- **Current model**: No privileged administrators beyond the owner
- **Database access**: OS-level file permissions on `db/custom.db`
- **Audit modification**: Only possible via direct database access (not via API)

### 4.4 Audit Log Tampering Risk

- **Via API**: Not possible (no delete/update route)
- **Via database**: Possible with OS-level access (not via API)
- **Mitigation**: File permissions + backup strategy + row-count verification

## 5. Security Test Evidence

- **AuditLog entries**: Financial operations recorded with actor, action, result, timestamp
- **AuthEvent entries**: All auth events logged (verified in auth-core.ts)
- **No delete path**: No API route deletes audit records (verified via route audit)
- **Append-only**: AuditLog entries created, never updated (verified in model usage)
- **Owner-only access**: AuditLog readable only with owner session (verified via ownerGuard on /api/audit)