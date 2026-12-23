# 05 — SKILLSDIRECTORY AND SKILL DISCOVERY QA (PHASE C)

**Verdict:** The integration client, quota governor and security gate are well built and extensively tested against a mock server (**21/21 PASS**). Live authenticated search is **BLOCKED** because no API key is configured. The public registry is reachable.

## 1. Live connectivity (2026-12-06)

| Endpoint | Result |
|---|---|
| `GET https://www.skillsdirectory.com/` | 200 HTML marketplace (832,523 skills advertised) |
| `GET /api/registry` | **200 `application/json`** — registry `1.0.0`, skills array with slug/description |
| `GET /api/v1/skills` (no key) | **401** `MISSING_API_KEY` with correct Bearer/x-api-key guidance |
| `GET /api-docs` | 200 but **HTML page**, not a machine-readable OpenAPI document |
| `GET /openapi.json` | 404 |

So: public registry discovery works; the authenticated v1 API is real and enforces keys; there is no published OpenAPI spec at the conventional paths, so the local client's assumptions cannot be validated against an authoritative schema.

## 2. Mock integration suite — 21/21 PASS

Executed with an isolated DB (`db/test-sd.db`) and the bundled mock server:

```
DATABASE_URL=file:../db/test-sd.db bun --conditions react-server scripts/test_skillsdirectory.ts
═══ SkillsDirectory test suite: 21 passed, 0 failed ═══
```

Verified:

1. v1 requests send `Authorization: Bearer <key>`; registry requests never carry the key.
2. `x-api-key` alternative supported; key never appears in errors/status.
3. Shared UTC-day quota cannot exceed the **80-request internal ceiling** (81st refused); documented free tier is 100/day with 20 reserved.
4. Concurrent employees cannot bypass the shared counter.
5. UTC midnight reset starts a fresh ledger.
6. `X-RateLimit-Remaining` / `X-RateLimit-Tier` are read and stored.
7. HTTP 429 pauses **all** requests until reset, with no retry storm.
8. Duplicate searches answered from cache at zero quota.
9. Pro-only endpoints (semantic search, scan, MCP) structurally blocked.
10. Missing key → typed `MISSING_API_KEY` before any network call; invalid key → typed error; registry still works.
11. Registry 500 / malformed JSON produce honest failures, not crashes.
12. Discovery stores candidates behind the security gate; grades C/D auto-rejected.
13. Untrusted skills are **never auto-installed** (no assignments, approvals or deployment).
14. Security-gate mapping is complete (A/B/C/D/F/missing).
15. Eligible candidate → evaluation → proposal → **owner approval** → deployed → rollback.
16. Purpose-planning budgets enforced with reserve-pool escape; five DB-driven reports generate from real rows.

## 3. Lifecycle enforcement

`DISCOVER → CLASSIFY → LICENSE_CHECK → SECURITY_REVIEW → SANDBOX_TEST → APPROVE → REGISTER → MONITOR`

- Implemented with an explicit owner-approval gate and audit rows; no external skill can acquire broker, secret or filesystem permissions (asserted in `test_skills_manager` 24/24 and the permissions suite).
- 11 locally authored `trading-memory/*/SKILL.md` skills exist and are versioned through the registry.

## 4. Gaps

| ID | Severity | Finding |
|---|---|---|
| SD-01 | **High (release)** | No live API key was supplied, so live search/metadata/retrieval could not be tested. The integration is **not verified in production**. |
| SD-02 | Medium | `/api-docs` is a human HTML page; no OpenAPI/JSON schema confirms the client's endpoint/field assumptions. |
| SD-03 | Medium | No live rate-limit headers or 429 behaviour observed from the real service; only simulated. |
| SD-04 | Low | Skill updates/versions are only exercised against mocks. |

## 5. Classification

| Capability | Status |
|---|---|
| Public registry connectivity | PASS |
| Auth/key handling (negative) | PASS |
| Search / retrieval / registration live | BLOCKED (no key) |
| Quota, retry, caching, 429 | PASS (mock) |
| Security review + no auto-install | PASS |
| Lifecycle + owner approval + rollback | PASS (mock/DB) |
