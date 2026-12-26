# Part 4 — Security, AI Agent Architecture, Permissions and Forensics Audit & Remediation

**Repository:** https://github.com/kishoreprince51/alpha-os  
**Branch:** release/github-publication  
**Starting commit SHA:** 66c52da701204e9526130099edf2151a735ab8c6  
**Audit date:** 2026-12-26

## 1. Skill orchestration

| Skill | Status |
|---|---|
| mandatory-skill-orchestrator | DISCOVERED / READ / INVOKED |
| security-engineering | READ / INVOKED |
| ai-agent-development | READ / INVOKED |
| advanced-systems-engineering | READ |
| python-backend | READ |
| production-operations-engineer | READ / INVOKED |

No recursive orchestrator invocation.

## 2. Defects found and fixed

### Defect D1 — Agent tool-permission check always denied / threw (FIXED)

- **Files:** `src/lib/agents/tool-permissions.ts`, `src/lib/agents/registry-enhanced.ts`
- **Symptom:** Permission seeds store two different shapes. Enhanced seeds store `{ research: ["read"], trade_execution: ["deny"] }` (arrays); legacy seeds store `{ research: { read: true } }` (objects). `canAgentInvokeTool` only understood the object-boolean shape, so every enhanced agent was denied all tools. `checkAgentToolPermission` called `JSON.parse(perms[category])` on an array, which throws `SyntaxError`, so the enhanced permission check failed at runtime.
- **Fix:** Added `isToolLevelGranted()` normalisation in `tool-permissions.ts` that understands both shapes. Array semantics: `"deny"` always wins; listed level grants; `execute`/`write` imply `read`. Object semantics: `deny: true` wins; `true` flag grants; `execute`/`write` imply `read`. `checkAgentToolPermission` uses the same normalisation and no longer throws.

### Defect D2 — `secret_access` could be granted (FIXED)

- **Files:** `src/lib/agents/tool-permissions.ts`, `src/lib/agents/registry-enhanced.ts`
- **Symptom:** `secret_access` is declared "always denied", but the restricted-tool branch allowed it when an explicit `AgentPermission` row existed.
- **Fix:** `secret_access` is now rejected unconditionally in both `canAgentInvokeTool` and `checkAgentToolPermission`, before any grant lookup. Covered by a test that creates an explicit grant and still expects denial.

## 3. Application security findings

- **Authentication:** scrypt (N=2^15, r=8, p=1) password hashing, constant-time verify, password policy (12+ chars, 3 character classes), 256-bit opaque session tokens stored as SHA-256, signed cookie `<token>.<exp>.<hmac>` (HMAC-SHA256) verified at the edge and re-checked in the database on every protected route.
- **Session expiry:** sliding idle TTL + absolute cap; expired sessions marked EXPIRED; logout and password change revoke sessions.
- **Authorization:** single-owner model. `src/proxy.ts` edge gate covers all routes; `ownerGuard()` re-checks the database per route. Public allowlist is explicit (login, setup, /api/auth, /api/health, /api/mcp with its own authorization).
- **CSRF:** mutating requests with an Origin header must be same-origin (proxy).
- **Rate limiting:** token-bucket limiter in proxy by route class; login/setup/password attempt limiters.
- **Input validation:** `parseStrictJson` with zod strict schemas; `boundedJsonObject` 64KB cap; upload extension allowlist + 50MB cap; upload filename is replaced with `uploadId + ext` (no path traversal).
- **Secrets:** env-based; recovery credentials AES-256-GCM encrypted at rest; `redact()` helper for logs. No secrets in client code found.
- **Audit:** `audit()` appends to `AuditLog`; no application update/delete helper exists; search found `auditLog.deleteMany` only in seed/test scripts, not in API routes.
- **Live trading:** `LIVE_TRADING_ENABLED=false`, `ENABLE_LIVE_ORDER_EXECUTION=false`; `createBrokerAdapter` returns null for non-paper brokers; paper adapter `supportsLive === false`.

## 4. Agent architecture findings

- **Registry:** `AgentRegistry` with role, capabilities, permissions, lifecycle status; `AgentTaskLog` for task status; `seedEnhancedAgents` defines 9 enhanced agents and 18 departments with hierarchy (`DEPARTMENT_HIERARCHY`).
- **Delegation:** `src/lib/office/task-delegation.ts`, `assignments.ts`, `ceo.ts`, `bus.ts` implement CEO → department delegation and reporting. Assignments complete only from execution records (per README claim).
- **Tool permissions:** fixed per Defects D1/D2. Fail-closed by default (unknown tool/agent → denied; missing permission → denied; restricted categories require explicit `AgentPermission`).
- **Audit trail:** `logToolInvocation` writes `AuditLog` rows with input/output/duration (truncated to 1000 chars).

## 5. Forensics and audit findings

- **Trade forensics:** `engine/alpha/forensic.py` (`forensic.report`) + `/api/paper/forensics` deterministic loss classification from journal fields (exit reason, forensic JSON, thesis). Not LLM-generated.
- **Decision traceability:** `DecisionLedger`, `TradePlan`, `AuditLog`, `RiskEvent` records link recommendation → decision → order → fill → trade. Paper trades store `forensicsJson` and `thesisJson`.
- **Audit integrity:** append-only via application modules. No DB-level trigger was found that blocks direct SQL updates; integrity relies on application-layer policy and SQLite file permissions. Not claimed as tamper-proof at the database level.

## 6. Tests executed

| Check | Result |
|---|---|
| `bun --conditions=react-server scripts/test_security_part4.mjs` (fresh test DB) | 20 passed, 0 failed |
| `bun --conditions=react-server scripts/test_auth.mjs` (fresh test DB) | 30 passed, 0 failed |
| `bunx tsc --noEmit` | PASS (exit 0) |
| Engine pytest (663 tests, prior run) | 663 passed |

## 7. Completion checklist

| Area | Status | Evidence |
|---|---|---|
| Authentication/session | DONE | `src/lib/auth-core.ts`, `auth-sessions.ts`; 30/30 auth tests |
| Authorization/RBAC | DONE | `src/proxy.ts`, `ownerGuard()`; single-owner model |
| API security | DONE | Route guards, CSRF origin check, rate limiting |
| Input validation | DONE | `parseStrictJson` (zod strict), upload allowlist, 64KB cap |
| Secrets handling | DONE | env-only, AES-256-GCM for recovery creds, `redact()` |
| Security headers | DONE | CSP tightened (Part security report; Tauri CSP) |
| Agent hierarchy | DONE | `registry-enhanced.ts` (agents, departments, hierarchy, lifecycle) |
| Agent delegation | DONE | `office/task-delegation.ts`, `assignments.ts`, `ceo.ts` |
| Tool permissions | DONE (fixed) | `tool-permissions.ts`; 20/20 security tests |
| Approval controls | DONE | Restricted tools require explicit `AgentPermission`; `secret_access` always denied |
| Provider reliability | PARTIAL | Provider config/fallback exists; no live provider verification in this audit |
| Local AI operation | PARTIAL | Ollama integration present; not exercised live in this audit |
| Memory/knowledge isolation | PARTIAL | Knowledge source compliance gate + owner-only access; single-owner isolation |
| Decision traceability | DONE | `DecisionLedger`, `TradePlan`, `AuditLog`, `RiskEvent` links |
| Trade forensics | DONE | `forensic.py`, `/api/paper/forensics` deterministic classification |
| Audit integrity | PARTIAL | Append-only in application; no DB-level tamper trigger |
| Security E2E tests | PARTIAL | Unit/integration security tests added (20); no browser E2E for security in this audit |
| Live execution restrictions | DONE | env flags false; broker adapter null; paper-only |

## 8. Remaining risks and blockers

- No database-level immutability trigger for `AuditLog`; direct SQLite writers could alter rows. Application APIs do not mutate/delete audit rows.
- Single-owner design means cross-user isolation is not applicable; the `Owner` row is the only identity.
- Provider/Ollama runtime behaviour not tested live (zero-budget constraint); status is code-reviewed only.
- No browser-based security E2E (penetration test) was executed; only unit/integration module tests.

## 9. Remote push confirmation

Changes committed and pushed to `github/release/github-publication`. Final SHA recorded after push.
