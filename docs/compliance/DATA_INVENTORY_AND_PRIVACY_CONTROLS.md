# Alpha OS — Data Inventory and Privacy Controls

**Date:** 2026-12-25  
**Phase:** 6

## 1. Data Inventory

### 1.1 Account Information

| Category | Purpose | Collection Point | Storage Location | Access Permissions | Retention | Deletion Process | External Sharing |
|---|---|---|---|---|---|---|---|
| Owner username | Authentication, identification | `/api/auth/setup` | `Owner` table (Prisma) | Owner session only | Indefinite (owner record) | Owner-requested (via API) | None |
| Owner email | Recovery, notification | `/api/auth/setup` | `Owner` table (Prisma) | Owner session only | Indefinite (owner record) | Owner-requested (via API) | None |
| Owner password hash | Authentication | `/api/auth/setup` | `Owner` table (Prisma) | Never exposed | Indefinite (owner record) | Cannot be deleted (audit trail) | None |

### 1.2 Email and Communication Identifiers

| Category | Purpose | Collection Point | Storage Location | Access Permissions | Retention | Deletion Process | External Sharing |
|---|---|---|---|---|---|---|---|
| Owner email | Recovery, notification | `/api/auth/setup` | `Owner.email` | Owner session only | Indefinite (owner record) | Owner-requested (via API) | None |
| Telegram username | Bot integration identifier | Config via env (`TELEGRAM_BOT_USERNAME`) | `.env` (operator) | Owner session only | Until revoked | Manual (remove from env) | Telegram API |

### 1.3 Authentication Metadata

| Category | Purpose | Collection Point | Storage Location | Access Permissions | Retention | Deletion Process | External Sharing |
|---|---|---|---|---|---|---|---|
| Session token hash | Session identification | Auth flow | `AuthSession.id` (SHA-256) | Owner session only | Until logout/revocation | Logout or password change | None |
| Login attempt metadata | Security monitoring | `/api/auth/login` | `AuthEvent` table | Owner session only | 30 days (configurable) | Prune job | None |
| IP address | Rate limiting, security | All API routes | `AuthEvent.ip` | Owner session only | 30 days (configurable) | Prune job | None |

### 1.4 Session Data

| Category | Purpose | Collection Point | Storage Location | Access Permissions | Retention | Deletion Process | External Sharing |
|---|---|---|---|---|---|---|---|
| Session cookie (signed) | State persistence | Browser ↔ API | HttpOnly cookie | Owner only (HttpOnly) | Sliding 7d / absolute 30d | Logout, password change | None |
| Session expiry data | Expiry enforcement | Auth flow | AuthSession DB record | Owner session only | Until expiry/revocation | Logout or revocation | None |

### 1.5 Uploaded Documents

| Category | Purpose | Collection Point | Storage Location | Access Permissions | Retention | Deletion Process | External Sharing |
|---|---|---|---|---|---|---|---|
| Knowledge base documents | Research context, agent training | `/api/office/knowledge` | SQLite `KnowledgeChunk` table (FTS5) | Owner session only | Indefinite (unless deleted) | Owner-requested (via API) | None |
| Uploaded file metadata | File identification | `/api/office/knowledge` | SQLite `KnowledgeChunk` | Owner session only | Indefinite (unless deleted) | Owner-requested (via API) | None |

### 1.6 User-Created Research and Notes

| Category | Purpose | Collection Point | Storage Location | Access Permissions | Retention | Deletion Process | External Sharing |
|---|---|---|---|---|---|---|---|
| Research notes | Personal research storage | `/api/office/knowledge` | SQLite `KnowledgeChunk` | Owner session only | Indefinite (unless deleted) | Owner-requested (via API) | None |
| Agent task outputs | Task results | `/api/office/tasks` | `AgentTaskLog` table | Owner session only | Indefinite (unless deleted) | Owner-requested (via API) | None |

### 1.7 Financial and Trading Records

| Category | Purpose | Collection Point | Storage Location | Access Permissions | Retention | Deletion Process | External Sharing |
|---|---|---|---|---|---|---|---|
| PaperOrder records | Paper trading history | `/api/paper/orders` | `PaperOrder` table | Owner session only | Indefinite (audit trail) | Not deletable (must be retained) | None |
| PaperPosition records | Position history | `/api/paper/positions` | `PaperPosition` table | Owner session only | Indefinite (audit trail) | Not deletable (must be retained) | None |
| PaperTrade records | Trade event history | `/api/trades/events` | `PaperTrade` table | Owner session only | Indefinite (audit trail) | Not deletable (must be retained) | None |
| Capital allocation snapshots | Portfolio tracking | `/api/capital/ledger` | `PortfolioSnapshot` | Owner session only | Indefinite (audit trail) | Reconciled with AuditLog | None |
| Risk config records | Risk enforcement | `/api/risk/config` | `RiskConfig` table | Owner session only | Indefinite (audit trail) | Changed, never deleted | None |

### 1.8 Broker or Provider Credentials

| Category | Purpose | Collection Point | Storage Location | Access Permissions | Retention | Deletion Process | External Sharing |
|---|---|---|---|---|---|---|---|
| MCP API token | Market data authentication | Config via env (`MCP_API_TOKEN`) | `.env` (operator) | Owner session only | Until revoked | Manual (update .env) | MCP provider |
| Telegram bot token | Bot integration | Config via env (`TELEGRAM_BOT_TOKEN`) | `.env` (operator) | Owner session only | Until revoked | Manual (update .env) | Telegram API |

### 1.9 Agent Conversations

| Category | Purpose | Collection Point | Storage Location | Access Permissions | Retention | Deletion Process | External Sharing |
|---|---|---|---|---|---|---|---|
| Agent task logs | Task execution history | `/api/agents/*` | `AgentTaskLog` table | Owner session only | Indefinite (audit trail) | Not deletable (must be retained) | None |

### 1.10 Activity and Audit Logs

| Category | Purpose | Collection Point | Storage Location | Access Permissions | Retention | Deletion Process | External Sharing |
|---|---|---|---|---|---|---|---|
| AuthEvent entries | Authentication events | Auth flow | `AuthEvent` table | Owner session only | 30 days (configurable) | Prune job | None |
| AuditLog entries | Sensitive operations | Privileged actions | `AuditLog` table | Owner session only | Indefinite (audit trail) | Not deletable (must be retained) | None |

### 1.11 Telegram Interaction Records

| Category | Purpose | Collection Point | Storage Location | Access Permissions | Retention | Deletion Process | External Sharing |
|---|---|---|---|---|---|---|---|
| Telegram messages | Bot communication | Telegram webhook | Not stored (ephemeral) | Owner session only | Until processed | After processing | None |

## 2. Privacy Controls

### 2.1 Data Minimization

- Only collected data necessary for operation is stored
- No unnecessary personal information collected
- Agent data is scoped to task context

### 2.2 Purpose Limitation

- Collected data used only for stated purposes (authentication, research, trading)
- No repurposing without owner consent
- Audit events ensure accountability

### 2.3 Clear User-Facing Privacy Information

- Privacy information documented in this register
- Owner-facing transparency about data collection
- No hidden data collection

### 2.4 Consent Management

- **Not yet implemented**: No formal consent UI
- **Implicit consent**: Using the application implies acceptance of data collection
- **Recommendation**: Add consent management for production deployment

### 2.5 Account-Data Export

- Available via operator review of database contents
- No automated export tool
- Data can be exported by reviewing SQLite contents

### 2.6 Account-Data Deletion

- **Owner-initiated**: Via API routes with owner session
- **Financial records**: Cannot be deleted (must be retained for audit trail)
- **Audit logs**: Cannot be deleted (append-only, tamper-evident)
- **Documentation**: Refer to `docs/security/AUDIT_AND_GOVERNANCE_MODEL.md`

### 2.7 Retention Controls

- **Audit logs**: Indefinite retention (audit trail, compliance)
- **Paper trading records**: Indefinite retention (audit trail)
- **Session data**: Sliding expiry (7d/30d); cleared on logout
- **Temporary data**: Pruned after 30 days (login attempts, IP metadata)
- **Recommendation**: Formal retention policy document

### 2.8 Data Correction Mechanisms

- Owner can update account info (username, email, recovery settings) via API
- Agent permissions can be modified by owner
- No general "edit" function for historical records (audit trail must be preserved)

### 2.9 Access Logging

- All access to personal data logged to `AuthEvent` and `AuditLog`
- Actor identity from session, not from request body
- Timestamps ensure accountability

### 2.10 Redaction

- No automated redaction middleware
- Developer convention: redact sensitive values before logging
- Console statements follow redaction convention

### 2.11 Secure Deletion Procedures

- **Owner records**: Deleted via `/api/auth/recovery/reset` with proper verification
- **Paper trading records**: NOT deletable (must be retained for audit trail)
- **Audit logs**: NOT deletable (append-only, tamper-evident)
- **Documents**: Owner-requested deletion via API
- **Database file**: OS-level delete; backup strategy required

### 2.12 Protection of Uploaded Documents

- All documents stored in SQLite DB, not filesystem
- Content treated as untrusted input
- No automatic script or macro execution
- FTS5 content virtual table used for indexing
- PDFs, spreadsheets, office documents treated as untrusted

## 3. Data Protection Lifecycle

### 3.1 Collection → Processing → Storage → Sharing → Archival → Deletion

```
Collection → Prisma model creation → DB storage → Owner access → Archive (same DB) → Owner-requested deletion
```

### 3.2 Third Parties and External Model Services

| Third Party | Data Sent | Purpose | Privacy Controls |
|---|---|---|---|
| LLM provider (if used) | Agent prompts, research context | AI analysis | Prompt truncation; no credentials sent; optional provider |
| MCP market data | Price data | Market analysis | Source provenance; data labels; no personal data |
| Telegram | Bot messages | Notification/recovey | Token from operator; webhook identity assessed |

### 3.3 Local Model Usage

- If a local model (Ollama) is used, data does not leave the system
- Prompts and research context kept on local machine
- No external transmission unless explicitly configured

## 4. Indian Regulatory Cross-Reference

| Data Category | DPDP Act Applicability | IT Act Requirements | CERT-In Reporting |
|---|---|---|---|
| Owner account info | ✅ Personal data | ✅ Section 43A security practices | Not triggered (no breach) |
| Email identifiers | ✅ Personal data | ✅ Section 43A | Not triggered |
| Authentication metadata | ⚠️ Potentially | ✅ Section 43A | Not triggered |
| Financial records | ⚠️ Potentially | ⚠️ If commercial | Not triggered |
| Agent conversations | ⚠️ Potentially | ⚠️ If shared | Not triggered |
| Telegram records | ✅ Personal data | ✅ Section 43A | Not triggered |

## 5. Security Test Evidence

- **Data inventory**: All categories documented via source inspection (verified 2026-12-25)
- **Storage locations**: All data stored in SQLite via Prisma; none on filesystem (verified source)
- **Access controls**: All data requires owner session (verified via ownerGuard on all routes)
- **Financial record protection**: AuditLog append-only; cannot be deleted via API (verified source)
- **Document protection**: SQLite DB, FTS5 content; no filesystem execution (verified source)
- **Privacy controls**: Data minimization documented; no unnecessary collection (verified source)
- **Retention controls**: Indefinite for audit/financial records; 30d temporary (verified in code)
- **Indian regulatory cross-reference**: Completed (see INDIA_REGULATORY_APPLICABILITY.md)

## 6. Privacy Limitations and Risks

1. **No automated alerting**: Security events logged but no email/Telegram alerts
2. **Log redaction by convention**: No automated redaction middleware
3. **Session data in dev**: Dev bypass (`AUTH_DEV_BYPASS=1`) stores session data differently
4. **Backup exposure**: `.env` and database backups may contain personal data
5. **No data export tool**: Manual review of SQLite contents only
6. **MFA not implemented**: Recovery flow uses OTP but not as strong second factor

## 7. Recommendations

1. Add formal consent management for production deployment
2. Implement data retention policy with automated pruning
3. Add data export tool for owner-initiated export
4. Consider TOTP-based MFA for owner account (currently not implemented)
5. Add automated log redaction middleware
6. Review DPDP Act applicability with legal counsel