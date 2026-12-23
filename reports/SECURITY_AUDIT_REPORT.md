# Security Audit Report

**Date:** 2026-12-22

## Dependency scans

### bun audit
- 5 vulnerabilities, all transitive:
  - prisma → @prisma/config → deepmerge-ts (high, stack exhaustion) — fix in <8.0.0
  - prisma → @prisma/config → effect (high, 2 ReDoS/context issues) — fix in >=3.22.0
  - sharp → semver (moderate, ReDoS) — fix in >=7.8.6
  - eslint-config-next → typescript-eslint → semver (moderate, ReDoS)
- None directly exploitable in app runtime (build-time/dev tooling).
- Recommendation: upgrade prisma/sharp/eslint-config-next when compatible; not done (would require verification).

### pip-audit
- 9 vulnerabilities, all in setuptools 65.5.0 (build tool only).
- Fix versions: 65.5.1 / 70.0.0 / 78.1.1 / 83.0.0 / 84.1.0.
- No runtime Python package vulnerable.

## Auth and authorization

- sessionSecret() requires ≥32 chars in production (16 in dev); proxy fails closed with 503 AUTH_NOT_CONFIGURED in production.
- Authorization gateway does not trust caller booleans; server-side checks; fail closed. Verified: POST /api/governance/authorize-live with all booleans true → denied.
- Unauthenticated API access → 401 at edge.
- Cross-origin mutations rejected (403 ORIGIN_REJECTED) — verified by api_test probe.

## Rate limiting

- bucketKey() ignores X-Forwarded-For unless RATE_LIMIT_TRUST_PROXY=1.
- auth class: 10/5min; order class: 60/min.

## Secrets

- .env not committed; .env.example provided. AUTH_SESSION_SECRET generated (32+ chars). No secrets in repo.

## Accepted risks

- Shared in-memory rate limiter (not distributed; single instance only).
- No CSRF token beyond SameSite Lax + origin check.
- Market data free providers unreachable (external).