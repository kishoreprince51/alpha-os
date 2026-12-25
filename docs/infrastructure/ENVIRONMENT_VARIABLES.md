# Alpha OS — Environment Variables

**Date:** 2026-12-25  
**Phase:** 5  
**Source:** `.env.example` (verified against actual codebase)

## 1. Safety Variables (CRITICAL — must be false in all environments)

| Variable | Default | Required | Description |
|---|---|---|---|
| `LIVE_TRADING_ENABLED` | `false` | Yes (safety) | Master switch for live trading. MUST be `false` unless explicitly authorized. |
| `ENABLE_LIVE_ORDER_EXECUTION` | `false` | Yes (safety) | Secondary switch for live order execution. MUST be `false`. |

**CI enforcement**: Both are set to `"false"` in `.github/workflows/ci.yml` env section.

## 2. Database

| Variable | Default | Required | Description |
|---|---|---|---|
| `DATABASE_URL` | `file:../db/custom.db` | Yes | SQLite connection URL. Relative paths resolve against `prisma/` dir. |

## 3. Authentication

| Variable | Default | Required | Description |
|---|---|---|---|
| `AUTH_SESSION_SECRET` | (none) | Production | Session signing key. Min 32 chars. CI uses placeholder. |
| `AUTH_DEV_BYPASS` | (unset) | No (dev only) | Set to `1` to bypass auth in development. NEVER in production. |
| `OWNER_SETUP_TOKEN` | (none) | First setup | Token for initial owner account creation. |

## 4. Server

| Variable | Default | Required | Description |
|---|---|---|---|
| `PORT` | `3000` | No | HTTP listen port. |
| `HOSTNAME` | `127.0.0.1` | No | Bind address. Use `0.0.0.0` only behind a reverse proxy. |
| `NODE_ENV` | `development` | Production | Set to `production` for production builds. |

## 5. Python Engine

| Variable | Default | Required | Description |
|---|---|---|---|
| `ENGINE_MODE` | `cli` | No | `cli` (per-call) or `http` (sidecar on ENGINE_PORT). |
| `ENGINE_PYTHON` | `python` | No | Python executable name/path. |
| `ENGINE_PORT` | `8810` | No (HTTP mode) | Port for HTTP engine sidecar. |

## 6. LLM Provider (Optional)

| Variable | Default | Required | Description |
|---|---|---|---|
| `LLM_PROVIDER` | `none` | No | `none`, `zai`, `nvidia`, or `ollama`. |
| `ZAI_API_KEY` | (none) | If zai | ZAI API key. Never commit. |
| `NVIDIA_API_KEY` | (none) | If nvidia | NVIDIA API key. Never commit. |
| `OLLAMA_BASE_URL` | `http://127.0.0.1:11434` | If ollama | Ollama server URL. |

## 7. Telegram (Optional)

| Variable | Default | Required | Description |
|---|---|---|---|
| `TELEGRAM_BOT_TOKEN` | (none) | If Telegram | Bot token from @BotFather. |
| `TELEGRAM_CHAT_ID` | (none) | If Telegram | Default chat ID for outbound messages. |
| `TELEGRAM_OWNER_USER_ID` | (none) | No | Owner's Telegram user ID. |
| `TELEGRAM_API_BASE` | (none) | No (test only) | Override Telegram API base URL for testing. |

## 8. Owner Password Recovery (Optional)

| Variable | Default | Required | Description |
|---|---|---|---|
| `EMAIL_SMTP_HOST` | (none) | If email recovery | SMTP server hostname. |
| `EMAIL_SMTP_PORT` | `587` | No | SMTP port (465 = implicit TLS, 587 = STARTTLS). |
| `EMAIL_SMTP_USER` | (none) | If email recovery | SMTP username. |
| `EMAIL_SMTP_PASSWORD` | (none) | If email recovery | SMTP password/app password. |
| `EMAIL_FROM` | (none) | If email recovery | Sender email address. |
| `TELEGRAM_BOT_TOKEN` | (none) | If Telegram recovery | (shared with Telegram section) |
| `TELEGRAM_OWNER_CHAT_ID` | (none) | No | Restrict pairing to known chat ID. |
| `TELEGRAM_WEBHOOK_SECRET` | (none) | If webhook | Webhook verification secret. |
| `OWNER_RECOVERY_PUBLIC_URL` | (none) | If webhook | Public HTTPS URL for Telegram webhook. |

## 9. Market Data (Optional, all disabled without entitlements)

| Variable | Default | Required | Description |
|---|---|---|---|
| `GITHUB_TOKEN` | (none) | No | Raises GitHub API rate limits. |
| `MARKET_DATA_API_KEY` | (none) | No | External market data API key. |
| `MARKET_DATA_API_BASE` | (none) | No | External market data API base URL. |

## 10. Other Optional Variables

| Variable | Default | Required | Description |
|---|---|---|---|
| `MCP_API_TOKEN` | (none) | No | MCP tool gateway token. |
| `SKILLSDIRECTORY_API_KEY` | (none) | No | SkillsDirectory integration key. |
| `SKILLSDIRECTORY_BASE_URL` | (none) | No | SkillsDirectory base URL. |
| `ALPHA_EMBEDDING_ENABLED` | (unset) | No | Enable vector embeddings. |
| `ALPHA_EMBEDDING_URL` | (none) | No | Embedding service URL. |
| `ALPHA_EMBEDDING_MODEL` | (none) | No | Embedding model name. |
| `ALPHA_EMBEDDING_DIM` | (none) | No | Embedding dimension. |
| `ALPHA_VECTOR_DB_URL` | (none) | No | Vector DB URL. |
| `ALPHA_VECTOR_DB_KEY` | (none) | No | Vector DB key. |
| `ALPHA_VECTOR_DB_COLLECTION` | (none) | No | Vector DB collection name. |

## 11. E2E / Development Overrides

| Variable | Default | Required | Description |
|---|---|---|---|
| `ALPHA_PROJECT_ROOT` | (auto) | No | Override project root for E2E harness. |
| `ALPHA_E2E_TMP` | (OS temp) | No | Override temp directory for E2E. |
| `BASE_URL` | `http://127.0.0.1:3000` | No (CI) | Base URL for API tests. |
| `TEST_DATABASE_URL` | (none) | No (CI) | Isolated test database URL. |

## 12. Validation at Startup

The application validates configuration at startup via:
- `src/lib/db.ts` — `dbBoot()` checks DATABASE_URL, WAL mode, FTS
- `src/lib/auth.ts` — `authHealth()` checks signing key, owner account
- `src/lib/llm.ts` — `llmStatus()` checks provider credentials
- `scripts/db_healthcheck.ts` — comprehensive startup validation

**Fail-safe behavior**: If `AUTH_SESSION_SECRET` is missing in production, the application logs a warning but does not crash (dev bypass is available). If `DATABASE_URL` is invalid, the application fails to start.

## 13. Security Rules

1. Never commit `.env` files (enforced by `.gitignore`).
2. Never log secrets (enforced by redaction in structured logging).
3. Never expose server-side env vars through frontend bundles (Next.js only exposes `NEXT_PUBLIC_*`).
4. Use OS environment or secret stores for production credentials.
5. Rotate `AUTH_SESSION_SECRET` and `OWNER_SETUP_TOKEN` after initial setup.
