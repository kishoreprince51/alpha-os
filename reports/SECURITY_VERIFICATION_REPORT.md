# Security Verification Report

**Date:** 2026-12-22

## Status

- **Auth:** sessionSecret() requires >=32 chars in production (16 in dev); proxy fails closed with 503 AUTH_NOT_CONFIGURED. Unauthenticated API → 401. Login → 200 with session cookie. Authenticated orders → 200.
- **Authorization gateway:** does not trust caller booleans; server-side checks; fail closed. Verified: POST /api/governance/authorize-live with all booleans true → denied.
- **Rate limiting:** bucketKey() ignores X-Forwarded-For unless RATE_LIMIT_TRUST_PROXY=1. auth class 10/5min, order class 60/min.
- **Secrets:** .env not committed; .env.example provided. No secrets in repo.
- **Dependency scans:** bun audit 5 vulns (transitive prisma/sharp/eslint). pip-audit 9 vulns (setuptools build tool only).
- **CSRF:** cross-origin mutations rejected (403 ORIGIN_REJECTED).

## Commands

- `curl http://127.0.0.1:3100/api/paper/orders` (no cookie) → 401.
- `curl -X POST .../api/auth/login` → 200, cookie set.
- `bun audit` → 5 vulns.
- `.venv/Scripts/python.exe -m pip_audit` → 9 vulns (setuptools).