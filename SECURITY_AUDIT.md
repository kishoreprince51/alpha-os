# SECURITY_AUDIT.md — pre-transformation security review

Audit date: 2026-11-11 · Scope: full repository, Docker config, DB, dependencies.
Severity: CRITICAL (exploitable, blocks production) · HIGH · MEDIUM · LOW/INFO.

## CRITICAL

### S-1. No authentication or authorization on any API route
- **Evidence:** `rg getServerSession|useSession|authOptions|NEXTAUTH src/` → no matches. `next-auth@4.24.11` is a declared dependency but unused. Every route under `src/app/api/**` accepts unauthenticated requests.
- **Explosive surface:** `POST /api/risk/kill` (engage kill switch — DoS on research), `POST /api/risk/config` (modify risk limits), `POST /api/settings` (change LLM provider), `POST /api/telegram` connect (exfiltrate a new telegram channel), `POST /api/paper/orders`, `POST /api/committee/run` (burn LLM budget), `GET /api/audit`, `GET /api/office/state`.
- **Context:** acceptable for a localhost dev tool; **blocks any deployment** where the port/proxy is reachable by others (Caddyfile implies public termination).
- **Fix (Stage 2):** owner authentication — first-boot bootstrap token from server console → sets owner password → session cookie (HttpOnly, SameSite=Lax, Secure behind Caddy); server-side session store; middleware guard for all `/api/*` except `/api/health` (liveness) and `/api/auth/*`; CSRF-safe by using SameSite cookie + JSON-only POST bodies; rate limiter (token bucket per session + global).

### S-2. Kill-switch and risk-config endpoints accept arbitrary remote input
- Compounding S-1: `POST /api/risk/config` mutates `RiskConfig` (capital, limits, tradingEnabled) without revalidation bounds beyond `risklib` checks; a remote attacker could set `maxRiskPerTradePct` absurdly high. Engine re-validates ranges, but the config API should enforce a server-side allowlist and bounds independent of client input. **Fix (Stage 2):** strict zod schemas, numeric bounds, owner-only role, audit on every change (already audited — keep), plus change-cooldown.

## HIGH

### S-3. Telegram bot token stored in SQLite
- `TelegramConfig.botToken` plaintext in DB file. Acceptable for v1 single-node (documented), but: DB backups would then contain the token; `db/custom.db` is inside the repo working tree (git-ignored? **verify**). **Fix (Stage 2/11):** keep token server-side, encrypt at rest with an env-held key (or OCI Vault in deployment), ensure `db/` is git-ignored, masked in all API responses (already masked ✓), never logged (verified ✓).

### S-4. No API rate limiting
- Only CEO chat is rate-limited (in-process 12/5 min). `POST /api/committee/run` can be hammered to exhaust LLM budget/circuit breaker and spawn unbounded sessions. **Fix (Stage 2):** global + per-route limits in middleware; committee/run also guarded by scheduler busy-flag (exists) and a hard concurrent-session cap.

### S-5. Scheduler busy-flag is not crash-safe
- `SchedulerState.busy=true` is set before a cycle and cleared after; a process crash mid-cycle leaves `busy=true` blocking all subsequent ticks **until another cycle path resets it** — actually the tick returns early forever; recovery depends on manual intervention. Reliability, but security-adjacent (availability). **Fix (Stage 3):** lease with expiry + heartbeat; stale lease reclaim.

## MEDIUM

### S-6. LLM output treated as data — mostly enforced, keep hardening
- Current: strict JSON parse, grounding check, fallbacks. Remaining: `llmJson` slices evidence to 12 KB — truncated JSON could produce malformed evidence strings fed to prompts (prompt-injection surface from retrieved web/news content once RSS lands). **Fix (Stage 4):** sanitize/structure external text before embedding into prompts; cap lengths; treat web content as untrusted data (wrap in delimiters, instruct model to ignore instructions inside evidence).

### S-7. CORS / CSP posture
- No explicit CORS config (Next defaults: same-origin for browser fetches — acceptable); no CSP headers. Behind Caddy add: `X-Frame-Options: DENY`, `Content-Security-Policy` baseline, `Referrer-Policy`, `X-Content-Type-Options`. **Fix (Stage 12, Caddyfile + next.config headers).**

### S-8. Dependency vulnerability surface
- 90+ npm deps; `next@16.1.1`, `prisma@6.11.1` current-ish at audit date; no `npm audit` gate in CI (no CI at all). Python: numpy/pandas/sklearn/xgboost/scipy pinned as `>=` floors — **unpinned**. **Fix (Stage 12):** lockfiles committed (bun.lock ✓), `pip freeze` lock for engine, audit job, no `latest` tags in Dockerfiles (verify: engine/Dockerfile uses python:3.12-slim — pin digest in production). Also `react-syntax-highlighter` and `@mdxeditor/editor` are unused-in-src candidates for removal (attack surface reduction).

### S-9. Secrets in docker-compose environment
- `KITE_API_KEY` etc. passed as env with empty defaults — fine; but compose warns they'd be visible in `docker inspect` to anyone with host access. Acceptable single-node; document. OCI Vault when available (Stage 12 docs).

## LOW / INFO

### S-10. `ENGINE_MODE=http` binds engine on 0.0.0.0:8810 in compose
- FastAPI has no auth; only the compose network exposes it. Bind to 127.0.0.1 or keep internal network only; never expose 8810 through Caddy. **Fix (Stage 12 compose hardening).**

### S-11. In-process SSE bus has no subscriber auth
- With S-1 fixed at middleware level, `/api/office/stream` inherits the session guard. Long-lived SSE connections bypass some middleware patterns — verify guard applies to streaming route (Next middleware applies; test it).

### S-12. Audit log is append-only by convention, not by constraint
- SQLite cannot enforce immutability; app code never updates/deletes AuditLog (verified by grep). Add hash-chain in Stage 11; document trust boundary.

### S-13. `scripts/api_test.mjs` and docs embed no secrets — verified
- `rg` for token/key patterns in repo found no hardcoded credentials; `.env` holds only DATABASE_URL + ENGINE_PYTHON. ✓ No findings.

### S-14. No path for remote code execution found
- Engine invoked via `execFile` with argv array (no shell interpolation) ✓; LLM never generates code that is executed ✓; no `eval`/`new Function` in src ✓; zod used on inputs at route level in most routes (verify remaining routes in Stage 2).

## Positive security properties to preserve
1. Deterministic Python risk firewall independent of LLMs; leverage unreachable in v1.
2. Paper-only: no broker order path exists at all; `LIVE_TRADING_ENABLED=false` env is documentation of intent (no code reads it — ensure no future code does without a full review gate).
3. Engine transport without shell interpolation; timeouts and maxBuffer set.
4. Telegram token masked in APIs; delivery log records statuses not secrets.
5. Data honesty labels prevent misrepresented live data.
6. Yahoo adapter complies with 429 backoff, no auth bypass.

## Prioritized remediation plan
| ID | Severity | Fix stage | Effort |
|---|---|---|---|
| S-1 auth | CRITICAL | Stage 2 | M |
| S-2 config bounds | CRITICAL | Stage 2 | S |
| S-4 rate limits | HIGH | Stage 2 | S |
| S-5 lease/heartbeat | HIGH | Stage 3 | M |
| S-3 token at rest | HIGH | Stage 2 (gitignore verify) + 11 (encryption) | S |
| S-6 prompt-injection hardening | MEDIUM | Stage 4 | M |
| S-7 headers | MEDIUM | Stage 12 | S |
| S-8 dependency locks/audit | MEDIUM | Stage 12 | S |
| S-9/S-10 deployment hardening | LOW | Stage 12 | S |
| S-12 hash chain | INFO | Stage 11 | S |

---

## 2026-12-06 Security Posture Update

- **Authentication**: production startup now FAILS FAST when `AUTH_SESSION_SECRET` is not explicitly configured (a generated key would be ephemeral in containers and silently invalidate sessions on restart). Dev mode keeps auto-generation. Compose requires the secret (`${AUTH_SESSION_SECRET:?…}`).
- **Authorization**: all new endpoints (`/api/paper/reconcile`, portfolio backtest CLI paths) sit behind `ownerGuard()`; market-data consumption remains dept-key + purpose gated with server-side enforcement (fail-closed).
- **Data rights**: per-source purpose permissions are enforced server-side; contractual metadata is exposed read-only for auditability. This is an engineering control, not legal advice.
- **Container**: non-root runtime user, `no-new-privileges`, frozen dependency lockfile, no masked build steps, healthcheck.
- **Secrets**: none hardcoded; `.env`/`*.db`/`db/` excluded from images and packages; `.env.example` carries empty placeholders only.
- **NOT DONE / BLOCKED**: Gitleaks, Trivy, CodeQL, SBOM generation and dependency licence scanning were not run (tools absent from this sandbox) — they must be added to CI before any production deployment claim.
- **Threat model priorities** (unchanged): broker credential protection, order injection, account isolation (now enforced by composite position identity), strategy-generated code execution (research workers remain credential-free).
