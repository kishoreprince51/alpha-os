# STAGE_REPORTS.md — honest per-stage completion reports

Format per the commissioning rules: what changed, affected files, tests run,
what is genuinely complete, remaining limitations.

---

## Stage 1 — Repository audit ✅ COMPLETE
Produced: CURRENT_ARCHITECTURE.md · EXISTING_FEATURE_AUDIT.md (48-row verified
feature table) · SECURITY_AUDIT.md (14 findings, S-1/S-2 critical) ·
TECHNICAL_DEBT.md (20 items with dispositions) · IMPLEMENTATION_ROADMAP.md ·
FEATURE_GAP_ANALYSIS.md (42-capability matrix + 4 documented deviations).
Baseline recorded: engine 58/58, API 54/54, TS clean, DB with real exercise
history (19 sessions, 17 recommendations, 27,800 bars).

## Stage 2 — Critical security & reliability fixes ✅ COMPLETE

**What changed**
1. **Owner authentication (S-1, CRITICAL).** Single-owner model with
   first-boot bootstrap: one-time setup token (hash persisted, 30-min expiry,
   printed to server console only) → owner password (scrypt, ≥10 chars) →
   HMAC-SHA256 session cookies (7-day TTL, HttpOnly, SameSite=Lax, optional
   Secure). Edge `src/proxy.ts` (Next 16 proxy convention) gates every
   `/api/*` route except `/api/health` + `/api/auth/*`, and redirects
   unauthenticated page visits to `/login`.
2. **CSRF defense in depth (S-6/S-7).** Cross-origin mutations (Origin ≠
   request origin) rejected with 403; JSON-only bodies + SameSite cookies.
3. **Rate limiting (S-4).** Per-IP token buckets in the proxy: auth 6/5 min
   (plus login brute-force lockout 5 denials/5 min/IP, 20/h global with
   constant-time compare), committee/scan 10/5 min, CEO chat 15/5 min, global
   300 burst / 5 rps sustained.
4. **Auth events audited.** New `AuthEvent` table records token issuance,
   bootstrap, login ok/denied, logout, rate-limit trips.
5. **Dependency & dead-code hygiene (D-5/D-6/D-14/D-18).** Removed 46 npm
   packages (incl. next-auth, @mdxeditor, socket.io examples, react-syntax-
   highlighter, dnd-kit, react-table, react-query, zustand, date-fns, recharts,
   next-intl, sonner/next-themes and 24 unused shadcn primitives); deleted
   orphan `services/kronos_service.py`, `examples/` (misleading socket.io
   sample), `tool-results/`, all `__pycache__`; tsconfig excludes scripts/
   skills/engine.
6. **Secrets hygiene (S-3/S-9).** `.gitignore` rewritten: `db/`, `*.db*`,
   `.env*` (with `!.env.example`), logs, pycache excluded. New `.env.example`
   documents every variable incl. AUTH_SECRET generation. Telegram token
   remains DB-stored + masked (encryption at rest scheduled Stage 11).
7. **Deployment hardening (partial S-9/S-10).** docker-compose: engine port
   made internal-only (`expose`, not `ports`), healthchecks for both services,
   named volume for the DB, AUTH_SECRET/COOKIE_SECURE wired. `.dockerignore`
   added (repo, db, secrets, docs excluded from image context).
8. **Frontend session handling.** `api()` helper redirects to `/login` on 401;
   SSE error path falls back to polling (which then redirects if expired).

**Affected files:** `prisma/schema.prisma` (+Owner, +AuthEvent) ·
`src/lib/authToken.ts` (new, edge-safe HMAC) · `src/lib/auth.ts` (new,
scrypt/bootstrap/login) · `src/proxy.ts` (new gate) ·
`src/app/api/auth/{status,bootstrap,login,logout}/route.ts` (new) ·
`src/app/login/page.tsx` (new) · `src/instrumentation.ts` (bootstrap issuance
+ dev seed) · `src/components/alpha/shared.tsx` (401 redirect) ·
`scripts/api_test.mjs` (auth section + cookie jar + logout/forgery tests) ·
`package.json`, `.gitignore`, `.dockerignore`, `.env.example`,
`docker-compose.yml`, `README.md` (§0 Security), 35 unused ui components
deleted.

**Tests run:** `bunx tsc --noEmit` clean · `eslint src` 0 errors · engine
pytest **58/58** · API suite **64/64** (10 new security checks: anon 401, page
redirect, public health, wrong password 401, login+cookie, authenticated
pass, cross-origin 403, logout teardown, cleared-cookie 401, forged-token 401).

**Genuinely complete:** no unauthenticated route reaches any business logic;
mutating routes already carried input bounds (verified in audit — risk config
ranges, order schema, telegram token format, CEO chat length, settings
allowlist); brute force and hammering are throttled; secrets are out of the
repo; the app is deployable behind Caddy with an owner login.

**Remaining limitations (scheduled later):**
- App Dockerfile still runs `npm run dev` (dev-image). Multi-stage production
  build (standalone output, non-root, digest-pinned bases) → Stage 12.
- Telegram token at rest is plaintext-in-DB (masked in APIs) → encryption
  Stage 11; OCI Vault option documented Stage 12.
- CSP/HSTS headers → Stage 12 (Caddyfile).
- Rate limiter is in-process (per-isolate) — sufficient for the single-node
  deployment; documented as a scaling boundary.
- SSE route protection relies on the proxy gate (cookie sent by EventSource
  same-origin — verified by the office tests passing authenticated).

## Stage 3 — Durable orchestration & task lifecycle ⏳ IN PROGRESS
