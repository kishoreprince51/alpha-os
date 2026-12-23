# SkillsDirectory Research Report

_Skills Intelligence & Workforce Development department — researched and verified 2026-11-29 by the Skills Development & Enablement Manager (Dr. Nandini). Every fact below was checked against the live provider documentation and API on this date. No feature is claimed as implemented unless it exists in code with tests (`scripts/test_skillsdirectory.ts`, 21/21 passing)._

## 1. Provider overview

| Fact | Value | Source |
|---|---|---|
| Service | SkillsDirectory — security-tested agent skills directory for Claude/coding agents | https://www.skillsdirectory.com/api-docs |
| Free plan | 100 requests/day, $0 | api-docs "Rate limits" table |
| Pro plan | 1,000 requests/day | api-docs (upgrade NOT permitted for Project Alpha without owner approval) |
| Enterprise | 10,000 requests/day, $199/mo | api-docs |
| Reset | Daily at midnight UTC | api-docs |
| Rate-limit headers | `X-RateLimit-Remaining` (requests left today), `X-RateLimit-Tier` (current tier) | api-docs |
| Security scanning | 120 detection patterns across 11 threat categories; grades A (90–100) → F (0–39) | api-docs |
| Listing default | `securityGrade=A` (pass `securityGrade=all` to disable) | api-docs |

## 2. Two separate documented interfaces

The provider exposes **two distinct APIs**. Project Alpha treats them separately (different auth, fields, quotas) and counts **every request to either interface** against the same shared internal ceiling.

### 2.1 Authenticated v1 API — `/api/v1/*`
- Auth: `Authorization: Bearer <key>` **or** `x-api-key: <key>`. Key stored only in `SKILLSDIRECTORY_API_KEY` (server-side env; blank placeholder in `.env.example`; never hardcoded, logged, exposed to the frontend or committed).
- Endpoints used (free plan):
  - `GET /api/v1/skills` — filters: `q`, `category`, `sort` (recent|votes|stars), `limit` (max 100; we use 10–20), `offset`, `verified`, `securityGrade`, `minSecurityScore`
  - `GET /api/v1/skills/{slug}` — single skill detail
  - `GET /api/v1/categories` — category list
  - `GET /api/v1/stats` — key usage statistics with 7-day history (`data.usage.today/remaining/limit/resetAt`)
- Error model: 400 `MISSING_PARAMETER`, 401 `MISSING_API_KEY`, 401 `INVALID_API_KEY`, 403 `TIER_RESTRICTED`, 404 `NOT_FOUND`, 429 `RATE_LIMIT_EXCEEDED` — body `{ "error": { "code", "message" } }`. Verified live: unauthenticated `GET /api/v1/stats` returned exactly this shape (HTTP 401, `MISSING_API_KEY`).
- **Free-tier field restriction (verified from the api-docs tier table):** Free receives *basic info (name, description, tags)* only. Author & GitHub stars, full content, security grade & score are **paid** fields. Consequence enforced in code: an absent grade is never invented — candidates without a grade are gated `UNVERIFIED_INSPECT_SOURCE`.

### 2.2 Public Registry API — `/api/registry`
- No authentication documented; 60-second upstream response cache (`Cache-Control: public, s-maxage=60, stale-while-revalidate=300`); "no rate limiting is enforced" — Project Alpha still counts registry calls against the shared ceiling and caches locally out of respect.
- `GET /api/registry?q&category&sort(votes|recent|stars)&limit&offset` → `{ registry, version, skills: [{ name, slug, description, repository (owner/repo), category, author, stars, verified, tags }], pagination }`.
- `GET /api/registry/{slug}` → adds `github { stars, forks, license }`, `worksWith`, `requiresTools`, author profile.
- Errors: `{ "error", "code" }` with `NOT_FOUND` / `NOT_AVAILABLE` (verified live).
- **Query semantics discovered live (2026-11-29):** search matches ALL query words — multi-word queries like `market data yahoo finance` return 0 results; single/short keywords work. The discovery planner was fixed accordingly and the discovery log records per-query honesty.

## 3. Paid features — structurally unreachable

| Blocked path | Why | Enforcement |
|---|---|---|
| `GET /api/v1/skills/search` | Semantic search — Pro+ | `SD_PRO_BLOCKED_PATHS` in `src/lib/skills/sd/client.ts`; `sdRequest()` throws `SdProEndpointError` before any quota is spent; test 9 proves zero network calls |
| `POST /api/v1/scan` | Skill grading — Pro keys only | same |
| `/api/mcp` | MCP server for Pro members | same |

No Pro/Enterprise purchase, no multiple keys, no scraping — the site is never fetched outside the documented APIs.

## 4. Live verification (real requests, 2026-11-29)

1. **Auth enforcement probe:** `GET /api/v1/stats` without key → HTTP 401 `MISSING_API_KEY` (documented body shape confirmed).
2. **Registry probes:** searches for `quantitative analysis` (70 total), `risk management` (455), `options trading` (18), `technical analysis` — all returned the documented field set; a detail lookup for a non-existent slug returned `NOT_FOUND`.
3. **Real discovery cycle through the production code path** (public registry fallback, no API key configured):
   - 4 budgeted searches (`market data`, `technical indicators`, `price action`, `quant`) + 6 detail lookups = 10 requests, all counted by the shared controller.
   - 22 unique candidates stored as `SkillRecord` rows with `sourceProvider=SKILLSDIRECTORY`, **all gated `UNVERIFIED_INSPECT_SOURCE`** (free tier returns no security grades) and `status=PENDING_EVALUATION` — zero installations, zero assignments, zero approvals.
   - Quota ledger after: 15/80 used (5 earlier requests from the first, narrower-query run — recorded honestly), 76 remaining, 0 errors, 0 cache misses retried.
   - Examples of real candidates found: “Stock Analysis” (aicodedecode/awesome-muse-skills), “Financial Statement Analyzer” (varunk130/claude-code-skills), “Us Stock Analysis” (LeoYeAI/agent-master-skills). All unverified → static inspection required before any proposal; most list no licence → licence review required.

## 5. Integration architecture (what was built)

| Component | File | Behaviour |
|---|---|---|
| Shared quota controller | `src/lib/skills/sd/quota.ts` | One `SdQuotaDay` row per UTC date = the system-wide ledger. Atomic serialised reservations; 80/day hard ceiling (env may only lower it); 20 reserved unused; per-endpoint/per-employee/per-purpose ledgers; 429 → pause until midnight UTC with no retry; purpose planning budgets (35/20/10/5/10) enforced as soft guards |
| API client | `src/lib/skills/sd/client.ts` | Cache-first GETs (search 6h, detail 24h, categories 24h, registry 6h, stats 1min — cache hits cost zero quota); typed errors (`SdAuthError`, `SdRateLimitError`, `SdHttpError`, `SdProEndpointError`, `SdQuotaExhaustedError`); v1 paths refuse to make ANY network call without a key; key never appears in errors or status |
| Discovery cycle | `src/lib/skills/sd/discovery.ts` | Gap-driven search plan (open SkillGaps first, then required-but-absent capabilities); ≤11 requests per cycle; security gate A/B/C/D/F/missing; duplicates by slug/repository; GitHub cross-check via the existing read-only client; honest per-cycle log stored on `DiscoveryRun` |
| Reports | `src/lib/skills/sd/reports.ts` | Generates `employee_skill_gap_matrix.md`, `recommended_skills_by_employee.md`, `skill_security_review.md`, `api_usage_and_quota_report.md`, `monthly_employee_skill_development_report.md` from real rows only |
| Scheduler | `src/lib/skills/manager.ts` | Weekly discovery now runs the SkillsDirectory cycle after the GitHub cycle (failures recorded, never fatal); monthly report refresh in the first days of each month (deduped by month key) |
| Dashboard | `src/components/alpha/alpha3.tsx` | SkillsDirectory widget: tier, documented limit, internal ceiling, consumed, remaining, reserved, cache hits, 429s, pause state, reset time, mode, last discovery, candidates, pending approvals, security-review breakdown |
| API | `src/app/api/skills/route.ts` | GET includes `skillsDirectory` status block; POST actions `sd_discover` and `sd_reports` (owner-guarded) |
| Database | `prisma/schema.prisma` | Additive models `SdQuotaDay`, `SdCache`; additive columns `SkillRecord.sourceProvider`, `.securityGrade`, `.gateStatus` (safe migration: backup first, FTS preserved, integrity ok) |

## 6. Security gate policy (addendum §7, enforced)

| Grade | Verdict | Automated action |
|---|---|---|
| A (90–100) | `ELIGIBLE_FOR_REVIEW` | stored for evaluation — never auto-approved |
| B (75–89) | `MANUAL_REVIEW_REQUIRED` | stored; manual review required before any proposal |
| C (60–74) | `REJECT_DEFAULT` | auto-rejected; exception requires explicit owner approval |
| D (40–59) / F (0–39) | `REJECT` | auto-rejected |
| missing | `UNVERIFIED_INSPECT_SOURCE` | stored as unverified; independent static inspection required; most free-tier candidates land here |

A grade is an input to the decision, never a guarantee. Untrusted skill code is never executed to inspect it.

## 7. Current status & owner configuration required

- **API key:** not configured → the system runs the documented public registry fallback (`REGISTRY_FALLBACK` mode). To enable the authenticated v1 interface (search filters `verified`/`securityGrade`/`minSecurityScore`, usage stats), the owner sets `SKILLSDIRECTORY_API_KEY` in `.env`. Only the free plan is used; Pro/Enterprise is not permitted without owner approval.
- **Reserved capacity:** 20 requests/day stay unused; the internal ceiling cannot be raised above 80 by configuration.
- **Test evidence:** `scripts/test_skillsdirectory.ts` — 21/21 passing against a mock server (no real quota consumed by routine tests).
