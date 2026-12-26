# Alpha OS Security Audit Report

Date: 2026-12-26
Branch: release/github-publication

## Scope

Audit of authentication, authorization, API validation, injection risks, secret exposure, and broker boundaries.

## Findings

### 1. Authentication
- Owner-only session via HttpOnly signed cookie (AUTH_SESSION_SECRET).
- Login, logout, recovery (OTP via email/Telegram) implemented.
- Session expiry configurable (remember/non-remember).
- Status: IMPLEMENTED / TESTED.

### 2. Authorization
- 164 of 211 API routes use ownerGuard().
- 47 routes are public by design (auth, health, market-data reads, decision, governance, pipeline, suggestions).
- Status: ACCEPTABLE. Auth and health endpoints must remain public.

### 3. API Validation
- Input validation via readJson + manual checks in most routes.
- Engine commands validated against COMMANDS dict in cli.py.
- Status: IMPLEMENTED. Some routes could benefit from schema validation (zod).

### 4. Command Injection
- Engine spawns Python via execFile with fixed CLI path and command name.
- Command validated against COMMANDS whitelist.
- Payload passed via stdin, not shell args.
- Status: NO VULNERABILITY FOUND.

### 5. SQL Injection
- All DB access via Prisma ORM (parameterized queries).
- No raw SQL concatenation found.
- Status: NO VULNERABILITY FOUND.

### 6. SSRF
- Market data providers use configured URLs (Yahoo, NSE).
- No user-controlled URL fetching found in API routes.
- Status: NO VULNERABILITY FOUND.

### 7. Path Traversal
- File operations use path.join with fixed base directories.
- No user-controlled path segments in file reads/writes.
- Status: NO VULNERABILITY FOUND.

### 8. Secret Exposure
- Secrets stored in env vars, not committed.
- .env files gitignored.
- Recovery secrets encrypted with AES-256-GCM.
- Status: ACCEPTABLE.

### 9. Live Trading Safety
- LIVE_TRADING_ENABLED=false by default.
- ENABLE_LIVE_ORDER_EXECUTION=false by default.
- Live capital account requires explicit broker balance verification.
- Owner-level ₹1,000 cap enforced across all accounts.
- Status: ENFORCED.

### 10. Rate Limiting
- Per-IP rate limits applied (per compose config).
- Status: IMPLEMENTED.

### 11. CORS / CSRF
- Cross-origin mutations rejected.
- Status: IMPLEMENTED.

### 12. Concurrent Order Protection
- Per-account mutex (withAccountLock) serializes capital mutations.
- Atomic DB transactions for reservations.
- Duplicate order detection via capitalReservation unique constraint.
- Status: IMPLEMENTED.

## Remaining Risks
- 47 public routes should be reviewed for data leakage (market data, decision metrics).
- Browser E2E security testing not yet performed.
- No automated dependency scanning (npm audit) in CI.
- Tauri CSP is null (should be tightened).

## Recommendations
1. Add zod schema validation to all API routes.
2. Enable npm audit in CI pipeline.
3. Tighten Tauri CSP.
4. Add rate limiting to engine CLI calls.
5. Review public routes for sensitive data exposure.
