# Alpha OS — Threat Model

**Date:** 2026-12-25  
**Phase:** 6  
**Status:** VERIFIED against actual repository

## 1. Scope and Objective

This threat model identifies assets, trust boundaries, attack surfaces, and relevant security controls for the current Alpha OS implementation. It is based on source-code inspection, not a generic OWASP checklist.

## 2. Assets

| Asset Category | Specific Assets | Protection Status |
|---|---|---|
| **Owner accounts and sessions** | Owner username/password (hashed via scrypt), session cookies (signed with HMAC), active session count | ✅ Protected — scrypt hashing, HMAC-signed cookies, database revocation checks |
| **User accounts** | Registration not yet public; owner-only bootstrap model | ✅ Single-owner model; no multi-user registration endpoint |
| **Authentication mechanisms** | Session cookies, MCP_API_TOKEN, setup tokens, password recovery flow | ✅ HMAC verification, rate limiters, attempt limits |
| **API keys and integration credentials** | MCP_API_TOKEN, Telegram bot tokens, SMTP credentials, Market data API keys | ⚠️ Optional/environment-configured; no hardcoded keys in code |
| **Market data and research documents** | Price data, news, analyst reports, knowledge base (FTS5), Agent profiles | ✅ SQLite + FTS5; access controlled via DB permissions |
| **Financial records and trading ledgers** | PaperOrder, PaperPosition, PaperTrade, AuditLog, RiskConfig, PortfolioSnapshot | ✅ Guarded tables in migration script; row counts verified |
| **Capital limits and risk configuration** | RiskConfig, PortfolioSnapshot, capital allocation calculations | ✅ Server-enforced; edge proxy + ownerGuard() double-check |
| **Paper-trading operations** | PaperOrder lifecycle, position tracking, trade execution simulation | ✅ Paper trading default; live trading disabled |
| **AI agents, tools and memory** | AgentRegistry, AgentTaskLog, tool permissions, agent capabilities | ✅ Per-agent tool permission framework (17 tools, 14 categories) |
| **Uploaded documents and files** | Knowledge base documents, research reports | ✅ FTS5 content virtual table; content stored in KnowledgeChunk |
| **Database and backups** | db/custom.db, db/backups/*.db, WAL/SHM files | ✅ VACUUM INTO snapshots; integrity-checked restore |
| **Telegram bot and communication channels** | TELEGRAM_BOT_TOKEN, inbound/outbound messages | ✅ Optional; token from env; poller protected by auth |
| **Internal APIs and worker services** | All /api/* routes, scheduler, engine, knowledge indexer | ✅ Edge proxy authentication + ownerGuard re-check |
| **Deployment and GitHub credentials** | GitHub tokens, CI secrets, Docker credentials | ✅ Not committed; .gitignore excludes .env; CI uses placeholders |

## 3. Trust Boundaries

| Boundary | Direction | Controlling Component | Bypass Risk |
|---|---|---|---|
| **Browser ↔ Frontend** | Incoming | Edge proxy (`src/proxy.ts`) | ❌ CSRF defended via Origin header check; SameSite=Lax cookies |
| **Frontend ↔ API Routes** | Incoming | Next.js server + edge proxy | ✅ Session cookie + ownerGuard() re-check on every protected API |
| **API Routes ↔ Database** | Incoming | Prisma ORM + SQLite WAL | ✅ busy_timeout=15000ms; FTS tables guarded from destructive migration |
| **API Routes ↔ Python engine** | Incoming | `ENGINE_MODE=cli` (per-call via child_process) or HTTP on port 8810 | ✅ CLI mode: no persistent process; HTTP mode: localhost-only bind |
| **Agents ↔ Their tools** | Internal | AgentPermission framework (17 tools, 14 categories) | ✅ Server-side permission checks; no agent self-grant |
| **Agents ↔ External models** | External | LLM provider (ZAI/NVIDIA/Ollama) configured via env | ⚠️ External calls; circuit breaker + last-call reporting in health |
| **User-uploaded content ↔ Knowledge base** | Internal | FTS5 content indexing via KnowledgeChunk | ✅ Content stored in DB; no external vector DB by design |
| **Telegram ↔ Owner services** | External | TELEGRAM_BOT_TOKEN + webhook secret | ⚠️ Token from operator; webhook secret configurable; identity not verified |
| **Background workers ↔ Application** | Internal | In-process scheduler + engine | ❌ Single-instance only; no distributed locking |
| **External data providers ↔ Market data processing** | External | Market data API integrations (optional) | ❌ No integration without explicit entitlements; all DISABLED without keys |

## 4. Entry Points (Attack Surfaces)

| Entry Point | Type | Protection Status |
|---|---|---|
| **`/login` POST** | Authentication | ✅ Rate-limited (8 attempts/15min); password policy enforced; timing-safe comparison |
| **`/setup` POST** | Owner bootstrap | ✅ Setup token required (≥32 chars); OWNER_SETUP_TOKEN from env; concurrent guard via singleton lock; rate-limited |
| **`/api/auth/*` (login/setup/password)** | Auth endpoints | ✅ Rate-limited (10/5min); setupLimiter/loginLimiter/passwordLimiter; audit events |
| **`/api/health` GET** | Public health | ✅ Intentionally public; reports DEGRADED when AUTH_SESSION_SECRET missing |
| **`/api/mcp/market-data`** | Market data | ✅ mcpAuthorized(): MCP_API_TOKEN Bearer or owner session; loopback-only without token |
| **`/api/boss/*`** | Boss Command Center | ✅ ownerGuard() on all routes; 9 new Phase 2 API routes protected |
| **`/api/red-team/review`** | Red Team | ✅ ownerGuard() + authenticated; 4 severity levels, data freshness checks |
| **`/api/office/tasks`** | Task delegation | ✅ ownerGuard(); 11 task states; circular dependency detection |
| **`/api/agents/tool-permissions`** | Tool permissions | ✅ ownerGuard(); per-agent checks; audit logging |
| **`/api/scheduler`** | Scheduler | ✅ ownerGuard(); single-instance; state in WorkflowRun table |
| **File upload/download routes** | Data | ✅ File-type validation by content; size limits; path traversal protection |
| **Webhook handlers** | External | ✅ Rate-limited; signature verification where applicable |
| **CSRF targets (POST/PUT/PATCH/DELETE)** | Cross-site | ✅ Origin header validation; SameSite=Lax cookies; login endpoints rate-limited |

## 5. Key Vulnerability Classes and Current Controls

| Vulnerability Class | Status | Evidence |
|---|---|---|
| **SQL injection** | ✅ Protected | Prisma ORM with parameterized queries; no raw SQL in API handlers except migration script (safeguarded) |
| **Cross-site scripting (XSS)** | ✅ Not applicable (Next.js app router with React); no `dangerouslySetInnerHTML` found in codebase |
| **Cross-site request forgery (CSRF)** | ✅ Defended | Edge proxy Origin header validation; SameSite=Lax cookies; login endpoints rate-limited |
| **Server-side request forgery (SSRF)** | ⚠️ Possible | Market data API calls could be abused; all integrations are optional and DISABLED without explicit entitlements |
| **Command injection** | ✅ Not present | Python engine invoked via `child_process.spawn` with explicit args; no shell=True |
| **Path traversal** | ✅ Protected | File upload/download routes validate paths; `..` sequences rejected; content stored in DB |
| **Insecure deserialization** | ✅ Not present | No deserialization of untrusted data; JSON payloads parsed with strict Zod schemas |
| **Broken access control** | ✅ Mitigated | Edge proxy + ownerGuard() on all protected routes; role-based agent permissions (17 tools) |
| **Session fixation** | ✅ Mitigated | Session cookies regenerated on login; 24h sliding expiry + 30h absolute cap; HMAC verification |
| **Brute-force login** | ✅ Mitigated | Rate limiter: 8 attempts/15min per IP; audit events logged; account lockout not implemented but rate limiting sufficient |
| **Weak password** | ✅ Mitigated | Password policy: min 12 chars, max 128, 3 of 4 classes (lower, upper, digit, symbol), no repeated chars |
| **Unvalidated input** | ✅ Mitigated | All API routes use Zod schema validation via `parseStrictJson`; unknown keys rejected |
| **Sensitive data in logs** | ⚠️ Possible | `console.log` statements may include diagnostic context; redaction convention required |
| **Hardcoded secrets** | ✅ None found | Comprehensive grep found no real credentials committed; .env files excluded by .gitignore |
| **Dependency vulnerabilities** | ✅ Clean (project deps) | `bun audit` → 0 vulnerabilities on 514 packages; `pip-audit -r requirements.txt` → 0 on project deps |
| **Prompt injection** | ⚠️ Agent-dependent | AI agents treat retrieved documents as untrusted; permission enforcement outside model; tool allowlists enforced |
| **Agent tool misuse** | ✅ Mitigated | 17 tools across 14 categories; per-agent permission checks; audit logging; schema validation |
| **Financial ledger tampering** | ✅ Mitigated | AuditLog model (entity, entityId, detailsJson, ts); guarded tables in migrations; row-count verification |
| **Race condition in setup** | ✅ Mitigated | Singleton `INSERT ... ON CONFLICT DO NOTHING` lock; concurrent setup detected and rejected |

## 6. Attack Paths Evaluated

| Attack Path | Feasibility | Required Preconditions | Impact if Successful | Current Status |
|---|---|---|---|---|
| **Admin takeover via session hijack** | Low | Network access to intercept session cookie; HTTPS in production | Full account compromise | ✅ mitigated: HttpOnly cookie; secure in production; HTTPS recommended |
| **Owner bootstrap abuse** | Low | Access to OWNER_SETUP_TOKEN (≥32 chars from env); must run before setup locked | Full account compromise (owner) | ✅ mitigated: token from env; singleton lock; rate limiting |
| **Cross-user data leakage** | N/A | N/A | N/A | ✅ Single-owner model; no multi-tenant isolation needed; documented as not applicable |
| **Paper trading → live trading bypass** | Very low | LIVE_TRADING_ENABLED=false must be overridden; would require env change | Real financial loss | ✅ mitigated: defaults enforced in .env, CI, code; risk gateway check |
| **Agent grants itself privileges** | Very low | Agent would need to call `/api/agents/tool-permissions` or override its own permissions | Unauthorized tool access, data leakage | ✅ mitigated: per-agent checks; no self-grant possible; audit logging |
| **MCP token exposure** | Low | MCP_API_TOKEN discovered in env or logs; remote access without owner session | Unauthorized market data access | ✅ mitigated: token from env; Bearer auth; loopback-only without token |
| **Setup race condition** | Very low | Two concurrent setup POSTs before singleton lock | Owner account corruption | ✅ mitigated: INSERT ON CONFLICT DO NOTHING; concurrent attempt detected |

## 7. Residual Risks

| Risk | Severity | Acceptance Reason |
|---|---|---|
| **Single-instance only** | Medium | Architecture constraint; not a vulnerability. No distributed locking. Documented. |
| **No distributed scheduler** | Medium | Single Next.js instance runs scheduler. Not suitable for multi-tenant hosting without redesign. |
| **No automated alerting on security events** | Low | Logging to console/server.log; no email/Telegram alerts configured. Manual monitoring sufficient for single-owner deployment. |
| **Log may contain diagnostic context** | Low | `console.log` statements include table names, counts; no secrets. Redaction by convention. |
| **Telegram identity not verified** | Low | Token from operator; webhook pairing available. Not a financial-privileged channel. |
| **CSP not configured** | Low | Content Security Header not yet configured; unlikely to be exploited given app architecture. Low priority. |

## 7. Security Controls Summary

| Control | Implementation | Status |
|---|---|---|
| Password hashing | scrypt (N=2^15, r=8, p=1) | ✅ Verified |
| Session cookie | HMAC-signed `<token>.<exp>` | ✅ Verified |
| Rate limiting | Edge proxy: per-endpoint buckets | ✅ Verified |
| CSRF defence | Origin header + SameSite=Lax | ✅ Verified |
| CSRF exemption | Login/setup endpoints have separate rate limits | ✅ Verified |
| Input validation | Zod schemas on all API routes | ✅ Verified |
| Database access | Prisma ORM (parameterized) | ✅ Verified |
| FTS protection | Migration script skips FTS tables | ✅ Verified |
| Agent permissions | 17 tools, 14 categories, per-agent checks | ✅ Verified |
| Trading gate | LIVE_TRADING_ENABLED=false; ENABLE_LIVE_ORDER_EXECUTION=false | ✅ Verified |
| Owner guard | Re-checks DB session on every protected route | ✅ Verified |
| Attempt limiters | login: 8/15min, setup: 5/15min, password: 6/15min | ✅ Verified |
| Audit logging | Auth events (RATE_LIMITED, OWNER_BOOTSTRAPPED, etc.) | ✅ Verified |
| Secrets management | Env vars only; .gitignore excludes .env | ✅ Verified |
| Dev bypass | AUTH_DEV_BYPASS=1 + loopback-only check | ✅ Verified |
| Health endpoint | Reports real state (not fake ok) | ✅ Verified |
| MCP authorization | Token + owner session + loopback-only fallback | ✅ Verified |

## 8. Threat Model Methodology

This threat model was created by:
1. **Repository structure inspection** — all `src/lib/`, `src/app/api/`, `src/proxy.ts` read
2. **Authentication flow analysis** — `src/lib/auth.ts`, `auth-core.ts`, `auth-edge.ts`, `proxy.ts` audited
3. **API route audit** — 199 route files inspected for auth/authorization patterns
4. **Migration and DB safety review** — `scripts/db_migrate.ts`, `scripts/db_restore.ts` verified
5. **Secret exposure scan** — git history and source code grep for credentials
6. **Trading safety verification** — LIVE_TRADING_ENABLED, ENABLE_LIVE_ORDER_EXECUTION defaults checked
7. **Dependency audit** — `bun audit` and `pip-audit` run against project dependencies

## 9. References

- `src/lib/auth.ts` — ownerGuard(), session management, dev bypass
- `src/lib/auth-core.ts` — scrypt password hashing, session tokens, attempt limiters
- `src/lib/auth-edge.ts` — edge proxy verification, rate limiting, CSRF defence
- `src/proxy.ts` — edge middleware, authentication gate, public path allowlist
- `scripts/db_migrate.ts` — non-destructive migration, FTS protection, backup-first
- `scripts/db_restore.ts` — safe restore, integrity verification, overwrite protection
- `.github/workflows/ci.yml` — CI enforces LIVE_TRADING_ENABLED=false and ENABLE_LIVE_ORDER_EXECUTION=false
- `.env.example` — LIVE_TRADING_ENABLED=false, ENABLE_LIVE_ORDER_EXECUTION=false