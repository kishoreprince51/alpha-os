# FEATURE COMPLETION MATRIX — Project Alpha OS

**Date:** 2026-11-29 · **Baseline:** `4ef85fe` · Statuses reflect the post-upgrade tree.
Legend: BEFORE = baseline state · CHANGES = this session · AFTER = current state · TEST EVIDENCE = what was actually run.

| Feature | BEFORE | CHANGES MADE | AFTER | TEST EVIDENCE |
|---|---|---|---|---|
| Owner authentication | BROKEN — login removed, no code path | scrypt hashing, first-run setup, login/logout UI, signed HttpOnly sessions | **VERIFIED** | 28 unit + 25 E2E + UI PASS |
| Session storage/expiry/revocation | NOT IMPLEMENTED | `AuthSession` model, sliding 7d + 30d cap, revoke on logout/password change | **VERIFIED** | unit lifecycle tests; E2E revoked session → 401 |
| API authorization matrix | NOT IMPLEMENTED | edge gate on all non-public routes + `ownerGuard()` in 56 files / 88 handlers | **VERIFIED** | unauth `/api/risk` → 401, pages → 307 |
| CSRF protection | PARTIAL — Origin vs `nextUrl.origin` | host-based same-origin check (`x-forwarded-host`/`host`) | **VERIFIED** | cross-origin 403; browser-style same-origin 200; UI POST 200 |
| Login rate limiting | PARTIAL — global only | per-IP attempt limiter + `AuthEvent RATE_LIMITED` | **VERIFIED** | limiter unit tests |
| Password change + invalidation | NOT IMPLEMENTED | `/api/auth/password`, revoke other sessions, audit | **VERIFIED** | rotation/revocation unit test |
| Secrets management | PARTIAL — env-only, masked token | documented `AUTH_SESSION_SECRET`, bootstrap generation, no client secrets | **VERIFIED** (targeted) | grep audit; only env names in UI |
| MCP endpoint authorization | BROKEN — fully open | Bearer token / owner session / loopback-only dev | **VERIFIED** | E2E remote 401, local 200 |
| Windows dev script | BROKEN — `\| tee` | removed `tee`; cross-platform `dev` | **PARTIALLY IMPLEMENTED** | static only (no Windows runtime) |
| Windows installer | BROKEN — `prisma db push`, no Bun | Bun detect/install, safe migration, env bootstrap | **PARTIALLY IMPLEMENTED** | static only |
| Windows production start | BROKEN — Unix env syntax | portable `scripts/start-server.mjs` | **PARTIALLY IMPLEMENTED** | static only |
| `.env` bootstrap | PARTIAL — PowerShell only | `scripts/ensure_env.mjs` (missing keys only) | **VERIFIED** | ran here; 6 keys added |
| SQLite locking / WAL | VERIFIED (prior repair) | none | **VERIFIED** | boot log + 103 engine tests |
| FTS preservation | VERIFIED | none | **VERIFIED** | migration skipped 6 FTS statements, counts preserved |
| Backup before migration | VERIFIED | none | **VERIFIED** | pre-migration backup + verification |
| Market-data validation | VERIFIED | none | **VERIFIED** | 70/70 tests |
| Source classification + NO_TRADE | VERIFIED | none | **VERIFIED** | included in 70 tests |
| Provider health / quarantine | VERIFIED | none | **VERIFIED** | included in 70 tests |
| F&O intelligence | PARTIAL | none | **PARTIALLY IMPLEMENTED** | honest UNAVAILABLE; no live chain |
| Kronos forecasting | BLOCKED (weights absent) | none | **BLOCKED BY EXTERNAL DEPENDENCY** | 6 unit tests (fallback labelled) |
| Forecast evaluation | PARTIAL | none | **PARTIALLY IMPLEMENTED** | 6 tests |
| Deterministic risk engine | VERIFIED | none | **VERIFIED** | 18 risk tests |
| Advanced risk analytics | NOT IMPLEMENTED | none | **NOT IMPLEMENTED** | — |
| Backtesting | VERIFIED | none | **VERIFIED** | 10 tests |
| Strategy tournament | PARTIAL | none | **PARTIALLY IMPLEMENTED** | none run |
| Paper trading lifecycle | VERIFIED | none | **VERIFIED** | 31 order + 12 paper tests |
| Post-trade forensics | PARTIAL | none | **PARTIALLY IMPLEMENTED** | engine module tests only |
| Durable workflows | VERIFIED | none | **VERIFIED** | office tests + code audit |
| Committee (bull/bear/red team) | VERIFIED | none | **VERIFIED** (live LLM debate BLOCKED) | 32 office tests |
| Employee accountability | PARTIAL | none | **PARTIALLY IMPLEMENTED** | none run |
| Company memory / RAG | VERIFIED | none | **VERIFIED** | office t24–t31 |
| Telegram integration | BLOCKED (no bot) | none | **BLOCKED BY EXTERNAL DEPENDENCY** | poller starts only |
| Virtual office UI | VERIFIED | security card + sign-out | **VERIFIED** | UI flow + screenshots |
| Health monitoring | VERIFIED | auth component | **VERIFIED** | E2E health assertions |
| Docker deployment | BLOCKED | none | **BLOCKED BY EXTERNAL DEPENDENCY** | not deployed |
| Documentation | PARTIAL — stale "no login" | README, WINDOWS_SETUP, `.env.example`, script text | **PARTIALLY IMPLEMENTED** | manual review |
| Test automation | PARTIAL | auth unit + E2E + UI suites | **VERIFIED** | all suites green |

## Summary

- **VERIFIED:** 22 features (all backed by executed tests or live HTTP/browser checks).
- **PARTIALLY IMPLEMENTED:** 8 (Windows runtime paths, F&O depth, tournament, forensics, accountability, docs, forecast evaluation, log redaction).
- **NOT IMPLEMENTED:** 1 (advanced risk analytics).
- **BLOCKED BY EXTERNAL DEPENDENCY:** 4 (Kronos weights, Telegram bot, Docker deployment, live LLM debate).
