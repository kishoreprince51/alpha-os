# MASTER AUDIT — Project Alpha OS

**Audit date:** 2026-11-29 (UTC+8) · **Branch:** `main` · **Baseline commit:** `4ef85fe`
**Auditor:** independent QA / principal-engineer pass over the existing repository (not a rebuild)
**Environment:** Linux sandbox · Bun 1.3.14 · Node 24.22.3 · Python 3.12.16 · Next.js 16.1.3 · Prisma 6.11 · SQLite (WAL, FTS5)
**Windows runtime:** NOT available in this sandbox — Windows findings are static/script-level and marked BLOCKED where a real run is required.

---

## 1. Baseline evidence (measured, not assumed)

| Check | Command | Result |
|---|---|---|
| Python deterministic engine | `cd engine && python3 -m pytest tests/ -q` | **103 passed** (risk 18, orders 31, paper 12, backtest 10, indicators 9, engine 13, Kronos 6, intraday 4) |
| TypeScript type check | `bunx tsc --noEmit` | **0 errors** |
| Production build | `npm run build` | **OK** — all 70 API routes + `/login` + Proxy middleware compiled, standalone server emitted |
| Market-data subsystem | `npm run test:market-data` | **70/70 passed** |
| Investment Office v4 | `npm run test:office-v4` | **32/32 passed** |
| Auth subsystem (new) | `bun run scripts/test_auth.mjs` | **28/28 passed** |
| Auth live E2E (new) | `bash scripts/test_auth_e2e.sh` | **25/25 passed** (evidence: `reports/E2E_AUTH_TEST_LOG.txt`) |
| Auth UI flow (new) | `python3 scripts/qa_auth_ui.py` | **PASS** — 0 console errors, 0 page errors, 0 hydration warnings |
| Database integrity | `PRAGMA integrity_check` + migration verify | **ok**; 28 guarded table counts preserved; 6 FTS statements preserved |
| Repository hygiene | `git ls-files | grep .env` | only `.env.example` tracked; no `.env`, no DB files in git |

## 2. Subsystem audit

Statuses use only: VERIFIED · PARTIALLY IMPLEMENTED · SCAFFOLD · NOT IMPLEMENTED · BROKEN · BLOCKED BY EXTERNAL DEPENDENCY.

| # | Feature | Existing implementation | Current status | Problem found | Required action | Test |
|---|---|---|---|---|---|---|
| 1 | Owner authentication | `Owner`/`AuthEvent` models existed; `proxy.ts` documented "password system removed" | **VERIFIED** (was BROKEN) | No login at all; anyone reaching the port had full owner access | scrypt (N=2^15,r=8,p=1) hashing, first-run setup at `/login`, login/logout UI | 28 unit + 25 E2E + UI PASS |
| 2 | Session management | none (no session model) | **VERIFIED** (was NOT IMPLEMENTED) | No session issuance, expiry or revocation | `AuthSession` table (sha256 token id, sliding 7d + 30d cap), HttpOnly/SameSite cookie, DB revocation | unit + E2E revocation (logout → 401) |
| 3 | API authorization | proxy did CSRF + rate limit only | **VERIFIED** (was NOT IMPLEMENTED) | 70 API routes had no owner check | edge gate on every non-public route + `ownerGuard()` in **56 files / 88 handlers** | unauthenticated → 307/401 in E2E |
| 4 | CSRF protection | origin compared to `nextUrl.origin` | **VERIFIED** (was PARTIALLY IMPLEMENTED) | Browser form posts got 403 in dev (Origin ≠ nextUrl.origin) | host-based same-origin comparison (`x-forwarded-host`/`host`) | cross-origin 403, same-origin 200 in E2E; UI POST 200 |
| 5 | Login throttling | global token bucket only | **VERIFIED** (was PARTIALLY IMPLEMENTED) | No per-account/per-IP login lockout | `AttemptLimiter` 8/15min + `AuthEvent RATE_LIMITED` | limiter unit tests |
| 6 | Password hashing | format documented in schema comment, no implementation | **VERIFIED** (was NOT IMPLEMENTED) | No code to hash/verify passwords | `hashPassword`/`verifyPassword` constant-time scrypt | 4 hashing unit tests |
| 7 | Password change + invalidation | none | **VERIFIED** (was NOT IMPLEMENTED) | No rotation, no session invalidation | `/api/auth/password`, revoke other sessions, audit `PASSWORD_CHANGED` | unit test (rotation + revocation) |
| 8 | Secrets in frontend | env-only provider keys, masked Telegram token | **VERIFIED** | — | none; confirmed only env-var *names* appear in UI text | grep audit |
| 9 | MCP endpoint authorization | none | **VERIFIED** (was BROKEN) | Read-only market-data MCP was fully open | Bearer `MCP_API_TOKEN` / owner session / loopback-only dev | E2E: remote header → 401, local → 200 |
| 10 | Windows dev launcher | `dev` script used `\| tee dev.log` | **PARTIALLY IMPLEMENTED** (was BROKEN) | `tee` is not available in CMD; `start_windows.bat` called it | removed `tee`; `dev` is now cross-platform | static only — BLOCKED on real Windows |
| 11 | Windows installer | `install_windows.bat` used `npx prisma db push`, never installed Bun | **PARTIALLY IMPLEMENTED** (was BROKEN) | `db push` can DROP the `knowledge_fts*` index; every script needs Bun | Bun check/install, safe `db_migrate.ts`, `ensure_env.mjs` | static only — BLOCKED on real Windows |
| 12 | Windows production start | `NODE_ENV=production bun … \| tee` (Unix syntax) | **PARTIALLY IMPLEMENTED** (was BROKEN) | Fails on Windows CMD/PowerShell | portable `scripts/start-server.mjs` launcher | static only |
| 13 | `.env` bootstrap | setup.ps1 only | **VERIFIED** | Windows/CMD users had no secret generation path | `scripts/ensure_env.mjs` (adds missing keys only, never overwrites) | executed here; added 6 keys to `.env` |
| 14 | SQLite locking | single connection + WAL + busy_timeout + retry | **VERIFIED** | none (already repaired in earlier work) | keep | boot log `journal=wal busy_timeout=15000ms` |
| 15 | FTS preservation | `db_migrate.ts` skips `knowledge_fts*`, aborts destructive diffs | **VERIFIED** | none | keep | this migration: 6 FTS statements skipped, counts preserved |
| 16 | Backup before schema change | VACUUM INTO + verification | **VERIFIED** | none | keep | backup created before `AuthSession` migration |
| 17 | Market-data validation | freshness, OHLC, duplicates, missing candles, calendar | **VERIFIED** | none | keep | 70/70 tests |
| 18 | Source classification | OFFICIAL/AUTHORIZED/UNOFFICIAL/EXPERIMENTAL/DELAYED/HISTORICAL/STALE/MOCK | **VERIFIED** | none | keep | included in 70 tests |
| 19 | NO_TRADE safety gate | MCP + deterministic risk gate | **VERIFIED** | none | keep | engine + market-data tests |
| 20 | Provider health / circuit breakers | registry, quarantine, fallbacks | **VERIFIED** | none | keep | 70 tests |
| 21 | F&O intelligence | contracts, greeks, expiry, OI where sourced | **PARTIALLY IMPLEMENTED** | Live option chain/depth unavailable; metrics must not be invented | keep honest UNAVAILABLE semantics; document | engine F&O tests subset |
| 22 | Kronos forecasting | real Kronos-mini backend + labelled statistical fallback | **BLOCKED BY EXTERNAL DEPENDENCY** | model weights / GPU not present in this environment | keep; verify with weights when available | 6 Kronos unit tests (fallback labelled) |
| 23 | Forecast evaluation | backend/version disclosure; walk-forward pieces | **PARTIALLY IMPLEMENTED** | Full drift/calibration suite not verified this session | extend | 6 tests |
| 24 | Deterministic risk engine | per-trade, daily, weekly, exposure, kill, leverage ban, consecutive losses | **VERIFIED** | none for core controls | keep | 18 risk tests |
| 25 | Advanced risk (Monte Carlo, correlation, gap) | not present | **NOT IMPLEMENTED** | Prompt §10 extras absent | implement in a later stage | — |
| 26 | Backtesting | date-aware charges + slippage, equity/drawdown | **VERIFIED** | walk-forward coverage partial | keep | 10 backtest tests |
| 27 | Strategy tournament | strategies route + leaderboard surfaces | **PARTIALLY IMPLEMENTED** | Promotion workflow not verified end-to-end | verify/complete | none run |
| 28 | Paper trading | lifecycle, partial fills, idempotency, SIMULATED labels | **VERIFIED** | none | keep | 31 order + 12 paper tests |
| 29 | Post-trade forensics | `engine/alpha/forensic.py` + API | **PARTIALLY IMPLEMENTED** | no dedicated test file | add tests | via engine module tests only |
| 30 | Durable workflows | leases, heartbeat, reconciler, DLQ, idempotency | **VERIFIED** | restart recovery not re-run this session | keep | office-v4 + code audit |
| 31 | Committee (bull/bear, red team) | 10 roles, evidence templates, LLM debate | **VERIFIED** | live LLM debate requires credentials | keep | office-v4 32 tests |
| 32 | Employee accountability | roster, predictions, leaderboard | **PARTIALLY IMPLEMENTED** | calibration/sample-size tests not re-run | verify | none run |
| 33 | Company memory (RAG) | FTS5/BM25 knowledge, citations | **VERIFIED** | none | keep | office tests t24–t31 |
| 34 | Telegram integration | poller, masked token, owner commands | **BLOCKED BY EXTERNAL DEPENDENCY** | no bot token configured here | keep | poller starts; no live send |
| 35 | Virtual office UI | 2.5D office, real states, SSE | **VERIFIED** | none | keep | UI flow + screenshot |
| 36 | Health monitoring | real component checks | **VERIFIED** | auth state was invisible | added `auth` component | E2E health assertions |
| 37 | Docker / deployment | Dockerfile + compose | **BLOCKED BY EXTERNAL DEPENDENCY** | not deployed in this environment | verify on target | none |
| 38 | Documentation | many docs, some stale | **PARTIALLY IMPLEMENTED** | "no login" statements were false after upgrade | README + WINDOWS_SETUP updated | manual review |
| 39 | Test automation | 103 py + 70 md + 32 office + 28 auth + 25 E2E | **VERIFIED** | no auth tests existed | added auth suites | all green |
| 40 | Log redaction | `redact()` helper exists | **PARTIALLY IMPLEMENTED** | not applied to every log call | sweep remaining logs | static review |

## 3. Critical defects found and fixed this session

1. **CRITICAL — authentication removed.** Any client that could reach port 3000 had full owner powers (risk config, kill switch, paper orders, LLM spend). Fixed with server-enforced owner auth (edge gate + DB-backed guards).
2. **HIGH — all 70 API routes unguarded.** No route required identity. Fixed with `ownerGuard()` on the sensitive surface plus a blanket edge gate.
3. **HIGH — MCP market-data endpoint fully open.** Fixed with Bearer/session/loopback authorization.
4. **HIGH — CSRF check rejected legitimate browser posts** (`Origin` vs `nextUrl.origin` mismatch in dev). Fixed with host-based comparison. Found only by the headless browser test.
5. **HIGH — Windows installer ran `prisma db push`**, which can drop the `knowledge_fts*` virtual table. Replaced with the safe migration runner.
6. **HIGH — Windows installer never installed Bun**, although every npm script requires it. Added detection + install.
7. **MEDIUM — Windows dev launcher broken by `tee`.** Removed; cross-platform `dev`.
8. **MEDIUM — production start used Unix-only env syntax.** Portable Node launcher.
9. **MEDIUM — no login rate limiting, no password change, no session invalidation.** Implemented + audited.
10. **LOW — docs/scripts claimed "no login".** Corrected.

## 4. Not verified / blocked (honest list)

- **Windows runtime**: scripts are static-verified only; no Windows machine in this sandbox. `install_windows.bat` / `start_windows.bat` / `start.ps1` must be run once on the target machine.
- **Live LLM calls**: no provider credentials in this environment; committee LLM debate and CEO inference were not exercised against a real provider.
- **Kronos-mini weights**: absent; statistical fallback is what runs (and is labelled as such).
- **Telegram bot**: not configured; poller starts but no message round-trip was tested.
- **Docker deployment**: not built/deployed here.
- **Advanced risk analytics** (Monte Carlo, correlation-aware exposure, gap simulation): not implemented.
- **Strategy tournament promotion workflow** and **post-trade forensic tests**: not verified end-to-end this session.

## 5. Dependencies between tasks

Security (auth) had to land before any production claim; Windows portability depends on the safe migration runner; MCP authorization depends on the auth primitives; health/monitoring exposes auth state; documentation depends on the final behaviour of all of the above.
