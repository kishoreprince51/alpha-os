# FINAL UPGRADE REPORT — Project Alpha OS

**Date:** 2026-11-29 (UTC+8) · **Baseline commit:** `4ef85fe` · **Scope:** security restoration, Windows portability, production hardening, verification.
**Final status:** **VERIFIED WITH LIMITATIONS** (see §10–§11 for exactly what is and is not proven).

---

## 1. Executive summary

The repository was audited, repaired and verified in place — no rebuild, no removed features. The single most serious finding was that **owner authentication had been removed**, leaving every API route (including the kill switch, risk configuration and paper-order endpoints) reachable by anyone who could reach the port. This is now fixed end-to-end: scrypt-hashed owner password, revocable server-side sessions, an edge gate over every non-public route, DB-backed guards on 88 sensitive handlers across 56 files, login throttling, CSRF host verification, and a full `AuthEvent` audit trail.

The second cluster was **Windows portability**: the dev script used `tee`, the installer used `prisma db push` (which can destroy the FTS knowledge index) and never installed Bun, and production start used Unix-only env syntax. All were replaced with portable equivalents.

Verification is real, not inferred: **103 Python engine tests, 70 market-data tests, 32 office tests, 28 auth unit tests, 25 live HTTP auth E2E checks and a headless-browser UI flow all pass**, TypeScript and the production build are clean, and the database migration preserved every guarded row count and all FTS tables.

What is **not** proven is stated explicitly: Windows scripts were not executed on Windows hardware, live LLM/Kronos/Telegram paths were not exercised (no credentials/weights), Docker was not deployed, and some advanced analytics (Monte Carlo risk, full tournament promotion) remain unimplemented.

## 2. Initial audit results (baseline)

- Python engine: 103/103 tests passing; TypeScript: 0 errors; market-data: 70/70; office v4: 32/32.
- Database: integrity `ok`, 71 tables, FTS5 virtual table + 5 shadow tables present.
- Critical defects: authentication absent; 70 unguarded API routes; open MCP endpoint; Windows launcher/installer broken; Unix-only production start.
- Full subsystem table: `reports/MASTER_AUDIT.md`.

## 3. Changes made

### Files created
- Auth core: `src/lib/auth-config.ts` (edge-safe constants), `src/lib/auth-edge.ts` (WebCrypto cookie verification), `src/lib/auth-core.ts` (scrypt, signing, limiter), `src/lib/auth-sessions.ts` (DB session lifecycle), `src/lib/auth.ts` (Next glue: cookies, `ownerGuard`, MCP authorization, health), `src/lib/auth-boot.ts` (secret bootstrap).
- API: `src/app/api/auth/{session,setup,login,logout,password}/route.ts`.
- UI: `src/app/login/page.tsx`, `src/components/auth/login-form.tsx`, `src/components/auth/sign-out.tsx`.
- Tooling: `scripts/ensure_env.mjs`, `scripts/start-server.mjs`, `scripts/apply_auth_guards.mjs`, `scripts/test_auth.mjs`, `scripts/test_auth_e2e.sh`, `scripts/qa_auth_ui.py`, `scripts/qa_auth_debug.py`.
- Reports: `reports/MASTER_AUDIT.md`, this file, `reports/FEATURE_COMPLETION_MATRIX.md`, `reports/E2E_AUTH_TEST_LOG.txt`, `reports/screens/*.png`.

### Files modified
- `prisma/schema.prisma` — additive `AuthSession` model (+ indexes).
- `src/proxy.ts` — authentication gate, host-based CSRF, dev-bypass loopback enforcement, public allowlist.
- **56 API route files / 88 handlers** — `ownerGuard()` inserted (risk, paper, settings, providers, telegram, CEO, committee, recommendations, approvals, scheduler, workflows, ledger, budget, audit, skills, office, market-data config, backtest, strategies, scan, models, departments, F&O, Kronos, regime, leaderboard, noticeboard, instruments).
- `src/app/api/mcp/market-data/route.ts` — authorization on GET and POST.
- `src/app/api/health/route.ts` — real `auth` component.
- `src/instrumentation-node.ts` — secret bootstrap + expired-session purge.
- `src/components/alpha/system.tsx` — Security card with sign-out.
- `package.json` — cross-platform `dev`, portable `start`, `env:ensure`.
- `scripts/windows/install_windows.bat`, `scripts/windows/start_windows.bat` — Bun detection/install, safe migration, env bootstrap, login hint.
- `start.ps1`, `setup.ps1` — env helper call, login text.
- `.env.example`, `README.md`, `WINDOWS_SETUP.md` — auth documentation.
- `db/custom.db` — additive migration only (backup taken first by the migration runner).

## 4. Bugs fixed

| # | Severity | Bug | Fix | Evidence |
|---|---|---|---|---|
| 1 | Critical | No owner authentication | scrypt + sessions + edge gate + route guards | 28 unit, 25 E2E, UI PASS |
| 2 | High | 70 API routes unguarded | 88 handlers guarded | unauthenticated 401/307 in E2E |
| 3 | High | MCP endpoint open | Bearer/session/loopback auth | remote 401, local 200 |
| 4 | High | Browser POSTs rejected by CSRF check | host-based same-origin comparison | same-origin 200, cross-origin 403 |
| 5 | High | Installer used `prisma db push` (FTS risk) | safe `db_migrate.ts` | migration run preserved FTS |
| 6 | High | Installer missing Bun | detect + install | static |
| 7 | Medium | `tee` broke Windows dev launcher | removed from `dev` | static |
| 8 | Medium | Unix-only production start | portable Node launcher | static |
| 9 | Medium | No throttling/password change/revocation | implemented | unit tests |
| 10 | Low | Docs claimed "no login" | corrected | docs |

## 5. Features completed

- First-time owner setup (no default password), secure login/logout, password change with session invalidation.
- Session expiry (7-day sliding, 30-day absolute) and immediate revocation on logout/password change.
- Server-side authorization matrix: pages + APIs gated at the edge; sensitive APIs re-check the DB.
- CSRF defence that works in dev and behind proxies; login rate limiting; auth audit events.
- Portable Windows installation/startup path with automatic `.env` key generation.
- Health endpoint auth visibility; expired-session housekeeping.

## 6. Test results

| Suite | Scope | Result | Evidence |
|---|---|---|---|
| `pytest engine/tests` | risk, orders, paper, backtest, indicators, Kronos, intraday | **103 passed** | console |
| `bunx tsc --noEmit` | whole codebase | **0 errors** | console |
| `npm run build` | production build | **OK** | console + standalone server emitted |
| `npm run test:market-data` | validation, freshness, quarantine, MCP | **70/70** | console |
| `npm run test:office-v4` | knowledge/RAG, finance, allocations | **32/32** | console |
| `bun run scripts/test_auth.mjs` | crypto, sessions, limiter, edge verifier | **28/28** | console |
| `bash scripts/test_auth_e2e.sh` | live HTTP: gate, setup, login, logout, CSRF, MCP, health | **25/25** | `reports/E2E_AUTH_TEST_LOG.txt` |
| `python3 scripts/qa_auth_ui.py` | headless browser first-run → office → reload → sign-out | **PASS** | `reports/screens/` |
| Migration verify | row counts + FTS + integrity | **preserved** | migration log |

## 7. Security findings

- **Fixed:** authentication, authorization, MCP access, CSRF correctness, login throttling, session revocation, secret bootstrap.
- **Verified:** no secrets in client code (only env-var names), `.env` and `db/` gitignored, Telegram token masked, `redact()` helper available.
- **Residual:** log redaction is not applied to every log statement (helper exists, coverage partial); no penetration test was performed; rate limiting is in-process (single-instance app by design).

## 8. Performance findings

- Proxy overhead measured in dev: typically **4–10 ms** per request (1.4 s only on first cold compile of a route).
- Session DB lookup only on protected routes; public routes unaffected.
- Production build completes; no bundle regressions observed.

## 9. Deployment readiness

- **Production build:** verified. **Standalone server:** emitted.
- **Docker:** configuration exists but was not built/deployed here — BLOCKED, do not claim production deployment.
- **Windows:** scripts corrected and statically verified; must be run once on the target Windows machine (BLOCKED in this environment).

## 10. Known limitations / remaining issues

1. Windows runtime behaviour untested on real hardware (PowerShell 5.1, CMD, path spaces).
2. Live LLM provider, Kronos-mini weights and Telegram bot were not exercised (no credentials/weights/token here).
3. Advanced risk analytics (Monte Carlo, correlation-aware exposure, gap simulation) not implemented.
4. Strategy tournament promotion and post-trade forensic coverage remain partial.
5. Log redaction not universal.
6. No external penetration test; auth is single-owner by design.

## 11. Required manual steps

1. **Windows:** run `scripts\windows\install_windows.bat` once, then `scripts\windows\start_windows.bat`. First run creates the owner password at `/login` (no default password).
2. **Existing installs:** run `setup.ps1` (or `bun run scripts/db_migrate.ts`) to apply the additive `AuthSession` migration; then restart the app once so the generated `AUTH_SESSION_SECRET` is active for the edge gate.
3. **Production:** set a strong `AUTH_SESSION_SECRET` (auto-generated if missing), keep `AUTH_DEV_BYPASS` unset, and set `MCP_API_TOKEN` if MCP is exposed beyond localhost.
4. Keep the server bound to localhost unless a reverse proxy + TLS are configured.

## 12. Final state

**VERIFIED WITH LIMITATIONS.** All changes are in the working tree on `main`, with reports and evidence under `reports/`. No live trading was enabled at any point (`LIVE_TRADING_ENABLED=false`, `ENABLE_LIVE_ORDER_EXECUTION=false`).
