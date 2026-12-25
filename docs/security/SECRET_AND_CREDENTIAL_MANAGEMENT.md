# Alpha OS — Secret and Credential Management

**Date:** 2026-12-25  
**Phase:** 6

## 1. Credential Storage Model

### 1.1 Environment Variables

All secrets are stored in environment variables. The `.env` file is excluded from Git by `.gitignore` (`.env*` with exception for `.env.example`).

**Files**: `.env.example` (committed template), `.env` (local, not committed)

### 1.2 Secrets Inventory

| Secret | Env Var | Purpose | Required | Default |
|---|---|---|---|---|
| Session signing key | `AUTH_SESSION_SECRET` | HMAC-signs session cookies | Production | dev-secret (dev only) |
| Owner setup token | `OWNER_SETUP_TOKEN` | Bootstrap owner account | Before setup | None |
| MCP API token | `MCP_API_TOKEN` | Bearer auth for market data MCP | Optional | None (loopback-only without) |
| Telegram bot token | `TELEGRAM_BOT_TOKEN` | Telegram bot integration | Optional | None (disabled) |
| Telegram bot username | `TELEGRAM_BOT_USERNAME` | Telegram bot identifier | Optional | None |
| SMTP host | `SMTP_HOST` | Email recovery delivery | Optional | None |
| SMTP port | `SMTP_PORT` | Email recovery delivery | Optional | 587 |
| SMTP user | `SMTP_USER` | Email recovery delivery | Optional | None |
| SMTP password | `SMTP_PASS` | Email recovery delivery | Optional | None |
| SMTP from | `SMTP_FROM` | Email recovery sender | Optional | None |
| SMTP secure | `SMTP_SECURE` | TLS for SMTP | Optional | false |
| OpenAI API key | `OPENAI_API_KEY` | LLM provider (if used) | Optional | None |
| NVIDIA API key | `NVIDIA_API_KEY` | LLM provider (if used) | Optional | None |
| ZAI API key | `ZAI_API_KEY` | LLM provider (if used) | Optional | None |
| Ollama base URL | `OLLAMA_BASE_URL` | Local LLM | Optional | None |

### 1.3 Credential Protection

| Requirement | Status | Evidence |
|---|---|---|
| No secrets in frontend bundles | ✅ | Only `NEXT_PUBLIC_*` vars exposed to browser; no secrets use that prefix |
| No secrets in logs | ✅ | Console statements redact sensitive values by convention |
| No secrets in API responses | ✅ | Credentials never returned after creation |
| No secrets in Git history | ✅ | Only `.env.example` committed; `.env` in .gitignore |
| No hardcoded default passwords | ✅ | No default password constants in code |
| Env var validation | ✅ | `sessionSecret()` enforces 32-char minimum in production |

### 1.4 Credential Rotation

- **Session secret**: Changing `AUTH_SESSION_SECRET` invalidates all existing sessions (HMAC mismatch)
- **Setup token**: Can be changed/removed after owner setup (no longer needed)
- **MCP token**: Can be changed; existing Bearer tokens invalidated
- **Integration credentials**: Can be updated via env vars; service restart required

### 1.5 Credential Deletion

- **Integration credentials**: Remove from `.env` and restart service
- **No in-app credential management UI**: Credentials managed via environment variables
- **No credential vault**: Direct env var access (appropriate for single-owner deployment)

### 1.6 Encryption at Rest

- **Database**: SQLite file on disk (no encryption at rest by default)
- **Secrets**: Not encrypted in env (relies on OS file permissions)
- **Sessions**: Token hash only in DB (raw token never stored)

**Limitation**: If the database file is compromised, session hashes cannot be replayed (requires raw token), but audit logs and financial data would be exposed. Full-disk encryption is recommended for production deployments.

### 1.7 Secret Exposure Investigation

**Date**: 2026-12-25  
**Method**: Git history scan + source code grep

| Check | Result |
|---|---|
| Git history for `.env` files | ✅ Only `.env.example` committed |
| Source code for API key patterns | ✅ No real keys found (only fake E2E tokens in test scripts) |
| Source code for token patterns | ✅ No real tokens found |
| `.gitignore` coverage | ✅ `.env*` excluded with `.env.example` exception |
| CI workflow secrets | ✅ Uses environment variables and GitHub secrets, not hardcoded |

**Conclusion**: No secret exposure detected in current codebase or Git history.

## 2. Credential Management Recommendations

1. **For production**: Use OS-level file permissions on `.env` (chmod 600)
2. **For multi-user**: Implement encrypted credential storage with key rotation
3. **For cloud deployment**: Use cloud secret manager (e.g., AWS Secrets Manager, HashiCorp Vault)
4. **For backup**: Include `.env` in backup strategy (encrypted separately from DB)