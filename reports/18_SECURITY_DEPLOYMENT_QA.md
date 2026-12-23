# 18 — SECURITY, DEVSECOPS AND DEPLOYMENT QA (PHASE P)

**Verdict:** Application-level auth/CSRF/skill-sandbox controls are solid, but the shipped dependency set contains **5 critical vulnerabilities, including unauthenticated RCE in Next.js on Windows**, and the required scanners/container runtime are unavailable. **This is a release blocker.**

## 1. Authentication and authorization

- Auth suite **28/28 PASS**: scrypt hashing, password policy, signed cookies, constant-time compare, attempt limiter, session expiry/revocation, password rotation revoking other sessions, purge, audit rows.
- Live: unauth protected API 401; weak setup 422; CSRF evil Origin 403; logout revokes; wrong password 401.
- `ownerGuard()` DB-checks sessions; first-run setup allowed only when no owner exists; `AUTH_DEV_BYPASS` only non-production loopback.
- MCP without token → 401; skills manager cannot trade/touch secrets/change risk (24/24).
- IDOR could not be tested (single-owner system, no second account API). XSS/SQL-injection were not penetration-tested; Prisma parameterisation and React escaping are the mitigations, not a test result.

## 2. Dependency vulnerabilities (executed)

```
$ bun audit
102 vulnerabilities (5 critical, 56 high, 36 moderate, 5 low)
```

Critical:

| Package | Installed | Advisory | Fixed |
|---|---|---|---|
| next | **16.1.3** | Unauthenticated RCE on Windows-hosted servers (GHSA-p293-qw3h-jr36) | **16.3.3** |
| next | 16.1.3 | Unauthenticated RCE in Image Optimization (AVIF) | 16.3.3 |
| next | 16.1.3 | Unauthenticated RCE in Image Optimization (SVG) | 16.3.3 |
| next | 16.1.3 | RCE in `use cache` returning typed arrays | 16.3.3 |
| cross-spawn | 7.0.6 | Command injection on Windows spawning batch files | 7.1.0 |

High examples: zod 4.3.5 (memory exhaustion; fixed 4.6.6), postcss/source-map-js 1.2.1 (event-loop DoS; fixed 1.2.2). The target platform is Windows, which makes the Next Windows RCE directly relevant.

## 3. Secret and code hygiene

- Repository grep for `sk-`, GitHub `ghp_`, AWS `AKIA`, Slack `xoxb-`, Telegram bot tokens found only **fake E2E tokens** in `scripts/test_alpha3_e2e.mjs` and `test_paper_upgrade_e2e.mjs`; no real secret committed.
- `.env` is gitignored; `.env.example` is missing (INST-02).
- Dockerfile: runs as non-root `USER alpha`, sets `LIVE_TRADING_ENABLED=false`/`ENABLE_LIVE_ORDER_EXECUTION=false`, has a healthcheck, guarded migration+start; no `|| true` masking.
- Compose binds the app to `127.0.0.1:3000`, has a dedicated `engine` service and a data volume.

## 4. Tooling reality

| Tool | Status |
|---|---|
| `bun audit` | RAN — 102 vulns |
| Docker CLI | present; **daemon not running** → container build/run NOT_TESTED |
| Trivy | ABSENT |
| Gitleaks | ABSENT |
| CodeQL | ABSENT |
| Semgrep | ABSENT |
| SBOM / OpenTelemetry / Prometheus / Grafana | not configured/found |
| Rate-limit induction | NOT_TESTED |

A configured/present tool is not a scan; absent scanners are reported BLOCKED, not passed.

## 5. Findings

| ID | Severity | Finding |
|---|---|---|
| SEC-01 | **Critical** | Next.js 16.1.3 on Windows has unauthenticated RCE advisories; fixed in 16.3.3. Upgrade is mandatory before any exposure. |
| SEC-02 | **High** | 102 dependency vulnerabilities (5 critical / 56 high) remain; `bun audit fix` not applied (audit mode). |
| SEC-03 | High | No container build or image scan could be performed (daemon down, Trivy absent). |
| SEC-04 | Medium | No SAST/secret-scanning (CodeQL/Gitleaks/Semgrep) executed; secret scan here was a manual grep. |
| SEC-05 | Medium | No rate-limit or IDOR penetration test; single-owner model limits multi-tenant risk but not throttling. |
| SEC-06 | Low | `.env.example` absent; operator setup relies on undocumented variables. |

## 6. Classification

| Area | Status |
|---|---|
| Auth/session/CSRF | PASS |
| Secrets in repo | PASS (manual scan) |
| Dependency security | **FAIL** |
| Container security | BLOCKED |
| SAST/DAST/scanners | BLOCKED / NOT_TESTED |
| Deployment hardening (Dockerfile/compose) | PASS (inspection only) |
| Live-trading safety defaults | PASS |
