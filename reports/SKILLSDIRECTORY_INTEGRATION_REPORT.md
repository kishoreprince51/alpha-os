# SkillsDirectory API + GitHub Skills Marketplace Integration — Final Delivery Report

**Date:** 2026-11-29 · **Implementer:** Skills Development & Enablement Manager workstream (Dr. Nandini, `SKILLS_DEV_MANAGER`) · **Status: IMPLEMENTED AND VERIFIED, WITH KNOWN LIMITATIONS (listed in §10)**

This is an **extension of the existing Skills Development & Enablement Manager** (commit `f4d01e0`), not a standalone agent. The existing roster (57 employees / 19 departments), lifecycle, approvals, scheduler, dashboard, Telegram and audit infrastructure were reused; nothing was duplicated and no existing employee was removed.

---

## 1. Existing vs newly implemented functionality

**Reused unchanged (existing):** evidence-based workforce registry (`registry.ts`), 12-stage upgrade lifecycle with owner approval and rollback (`lifecycle.ts`), GitHub read-only client (`github.ts`), permission boundary (`permissions.ts`), workforce scheduler + dedupe keys (`manager.ts`, `instrumentation-node.ts`), Skills Intelligence Centre UI, Telegram alerting, `AuditLog`.

**Newly implemented (this task):**

| Capability | Proof |
|---|---|
| Shared SkillsDirectory quota controller (80/day UTC, atomic, system-wide) | `src/lib/skills/sd/quota.ts` + tests 3, 4, 5, 7 |
| SkillsDirectory API client (v1 + Registry, cached, typed errors, Pro-block) | `src/lib/skills/sd/client.ts` + tests 1, 2, 6, 8, 9, 10 |
| Gap-driven discovery with security gate (A/B/C/D/F/missing) | `src/lib/skills/sd/discovery.ts` + tests 12a–d |
| GitHub Marketplace + agent-skills ecosystem research (real, cited) | `docs/github_marketplace_research_report.md` |
| SkillsDirectory provider research (verified against live docs/API) | `docs/skillsdirectory_research_report.md` |
| 5 DB-driven reports (gap matrix, recommendations, security review, quota usage, monthly) | `src/lib/skills/sd/reports.ts` + `docs/*.md` |
| Dashboard widget (tier, ceiling, consumed, remaining, cache, pause, candidates, approvals, security status) | `src/components/alpha/alpha3.tsx` (SkillsCentre) |
| API surface | `GET /api/skills` → `skillsDirectory` block; `POST sd_discover` / `sd_reports` |
| Scheduler integration | weekly = GitHub + SkillsDirectory cycles; monthly report refresh (`MONTHLY_REPORTS`) |
| Additive DB models | `SdQuotaDay`, `SdCache`; `SkillRecord.sourceProvider/.securityGrade/.gateStatus` |
| Live end-to-end verification against the real provider | §3 below |

## 2. SkillsDirectory API integration details

- **Two separate documented interfaces**, treated distinctly (different auth/fields/quotas), all counted against ONE shared internal ceiling:
  - **v1 (authenticated):** `GET /api/v1/skills` (`q`, `category`, `sort=recent|votes|stars`, `verified`, `securityGrade`, `minSecurityScore`, `limit`, `offset`), `GET /api/v1/skills/{slug}`, `GET /api/v1/categories`, `GET /api/v1/stats`. Bearer or x-api-key; both supported.
  - **Registry (public):** `GET /api/registry` (q/category/sort/pagination) and `GET /api/registry/{slug}` (github.license, worksWith, requiresTools).
- **Documentation verified live** on 2026-11-29 (both pages fetched; unauthenticated v1 probe returned the documented 401 `MISSING_API_KEY` body).
- **Free-tier field restriction honoured:** free plan receives basic info only (name/description/tags) — author+stars, full content and security grade are paid fields. The code never invents a grade; absence → `UNVERIFIED_INSPECT_SOURCE`.
- **Key handling:** `SKILLSDIRECTORY_API_KEY` server-side env only; blank placeholder in `.env.example`; never hardcoded/committed/logged/exposed to the frontend (test 2). No key → v1 fails fast with zero network use; documented registry fallback runs (test 10).
- **Paid endpoints structurally blocked:** `/api/v1/skills/search` (Pro+), `/api/v1/scan` (Pro), `/api/mcp` — `SdProEndpointError` before any quota or network use (test 9). No Pro/Enterprise purchase; no multi-key evasion; no site scraping.
- **Live discovery fact:** the Registry API matches ALL query words — multi-word queries return 0 results. The planner now uses single/short keywords (fix verified live).

## 3. Verified free-tier quota enforcement

| Requirement | Implementation | Test |
|---|---|---|
| 100 documented / **80 internal ceiling** / **20 reserved unused** | constants in `quota.ts`; env `SD_DAILY_CEILING` may only lower | 3b |
| Atomic shared counter per UTC day (all employees, all endpoints, retries included) | `SdQuotaDay` row + serialised reservations | 3, 4 |
| Concurrent employees cannot bypass | all reservations funnel through `reserve()`; ledger capped at exactly 80 under 60-way concurrency | 4 |
| UTC daily reset at midnight | `utcDateKey` / `nextUtcReset`; new day starts at zero | 5 |
| `X-RateLimit-Remaining` / `X-RateLimit-Tier` read + stored | captured per response into the ledger | 6 |
| HTTP 429 → pause until documented reset, no retry | `SdRateLimitError` + `pausedUntil`; zero further network calls | 7 |
| Duplicate searches cached (zero quota) | `SdCache` (search 6h, detail 24h, categories 24h, registry 6h, stats 1min) | 8 |
| Purpose planning budgets (35/20/10/5/10) | soft guards + explicit reserve-pool escape | bonus |
| **Live evidence** | real cycle: 10 budgeted requests (4 searches + 6 details) + 5 from the first narrow-query run = **15/80 used, 65 remaining, 0 errors, reset 2026-11-30T00:00Z**; ledger persisted in `db/custom.db` | `docs/api_usage_and_quota_report.md` |

## 4. GitHub Marketplace research results (summary)

16 verified Marketplace **Apps** + 1 verified **Action**, with categories (CircleCI, Travis CI, Snyk, SonarCloud, Codacy, Codecov, Coveralls, CodeFactor, GitGuardian, Renovate, Datadog, Zenhub, Mergify, Imgbot, Hound, LogRocket; Trivy Action). Honest negatives recorded: Sentry/New Relic/Dependabot-as-listing/gitleaks/Cypress/Grafana etc. are NOT Marketplace listings (404-probed); CodeQL is GitHub-native. **Classification rule enforced:** Marketplace tools are infrastructure (Actions/Apps) — they are recommended to DevOps/QA workflows and are never labelled Agent Skills. Full table with categories, publisher parsing, relevance mapping and source URLs: `docs/github_marketplace_research_report.md`.

## 5. GitHub Agent Skills research results (summary)

- **Official:** `anthropics/skills` (202,083★, pushed 2026-11-16, repo-level licence null → per-skill licences, docx = Apache-2.0, 19 skills); `google/skills` (25,219★, Apache-2.0, pushed today); `vercel-labs/skills` (41,326★, MIT — the `npx skills` CLI); `vercel-labs/agent-skills` (35,119★, licence UNVERIFIED).
- **Format:** agentskills.io — a skill is a folder with `SKILL.md` (name/description metadata minimum, optional scripts/references/assets).
- **skills.sh:** Vercel-run leaderboard with install telemetry; explicitly not a security authority (their own words) — used as discovery source only.
- **Third-party packs verified** (stars recorded, never trusted): mattpocock/skills (335k, MIT), obra/superpowers (329k, MIT), ui-ux-pro-max-skill, caveman, impeccable, hyperframes, awesome lists (ComposioHQ 80.5k — licence unverified; VoltAgent 37.6k MIT), microsoft/azure-skills, supabase/agent-skills, larksuite/cli.
- **Finance/trading candidates** (all RESEARCH-ONLY): agiprolabs/claude-trading-skills (608★, MIT), maverick-mcp (738★, MIT), yahoo-finance-mcp (372★, MIT), sec-edgar-mcp (**AGPL-3.0 → denied by licence policy**), QuantConnect/mcp-server (Apache-2.0), metatrader bridge (**rejected by policy — order placement is forbidden for the Skills Manager**).

## 6. Employee-by-employee skill recommendations

Generated from the real roster + real discovery rows: `docs/recommended_skills_by_employee.md` (42 employee sections with scores, verified weak capabilities and candidate skills mapped by category) and `docs/employee_skill_gap_matrix.md` (57-employee matrix, open-gap ledger, per-department required-vs-discovered coverage). Prioritisation is gap-first: employees with MISSING/BLOCKED capabilities come before already-covered skills; no daily searches are run for employees whose coverage needs no change.

## 7. Security review results

- Gate policy implemented and tested: A→eligible, B→manual review, C→reject by default, D/F→reject, missing→unverified-inspect-source (test 12c).
- **Real-run outcome:** all 22 candidates from the live provider run are `UNVERIFIED_INSPECT_SOURCE` / `PENDING_EVALUATION` (free tier returns no grades); most list no licence → licence review required before any proposal. 0 rejected-by-grade in the live run because the provider returned no grades on free tier; grade-based auto-rejection is proven by tests 12a (D and C candidates auto-rejected in the mock).
- **No auto-install:** after discovery — 0 assignments, 0 approvals, 0 integrated rows (test 12b). Untrusted code is never executed; inspection is static.
- **Skills Manager powers unchanged:** broker secrets, trading, live-trading, risk limits, self-permission, self-merge, arbitrary code execution, and `bypass_api_quota` all denied (test 12d).
- Full candidate-by-candidate table + standing rules: `docs/skill_security_review.md`.

## 8. Tests and test results (full suite, 2026-11-29)

| Suite | Result |
|---|---|
| `scripts/test_skillsdirectory.ts` (NEW — mock server, zero real quota) | **21/21 PASS** |
| `scripts/test_skills_manager.mjs` (existing workforce suite) | **24/24 PASS** |
| Office v4 unit/integration | **32/32 PASS** |
| Market-data suite | all PASS (incl. department↔CEO comm checks) |
| Python quant engine (`pytest engine/tests`) | **125 passed** |
| `tsc --noEmit` | 0 errors |
| `bun run build` (production) | ✓ compiled, 36/36 pages |

Test requirement coverage (addendum §11): authentication ✓; key never exposed ✓; 80-ceiling ✓; concurrency ✓; UTC reset ✓; rate-limit headers ✓; 429 pause/no-retry ✓; cache dedupe ✓; Pro-only endpoints unreachable ✓; missing/invalid keys safe ✓; registry errors never crash the manager ✓; untrusted skills never auto-installed ✓; approval + rollback workflows ✓. Existing tests were not weakened — the prior 24-check suite passes unchanged.

## 9. Files changed

**New:** `src/lib/skills/sd/quota.ts`, `src/lib/skills/sd/client.ts`, `src/lib/skills/sd/discovery.ts`, `src/lib/skills/sd/reports.ts`, `scripts/test_skillsdirectory.ts`, `scripts/run_sd_live.ts`, `docs/skillsdirectory_research_report.md`, `docs/github_marketplace_research_report.md`, `docs/employee_skill_gap_matrix.md`, `docs/recommended_skills_by_employee.md`, `docs/skill_security_review.md`, `docs/api_usage_and_quota_report.md`, `docs/monthly_employee_skill_development_report.md`, `reports/SKILLSDIRECTORY_INTEGRATION_REPORT.md` (this file).

**Modified (additive):** `prisma/schema.prisma` (SdQuotaDay, SdCache, 3 SkillRecord columns — safe migration: backup verified, FTS preserved, integrity ok); `src/lib/skills/permissions.ts` (+`search_skill_directory` allowed, +`bypass_api_quota` denied); `src/lib/skills/manager.ts` (weekly SD cycle, monthly reports, dashboard block); `src/app/api/skills/route.ts` (sd status + 2 actions); `src/components/alpha/alpha3.tsx` (SkillsDirectory widget); `.env.example` (blank `SKILLSDIRECTORY_API_KEY=` + comments); `docs/SKILLS_MANAGER_ARCHITECTURE.md`, `docs/SKILLS_MANAGER_OPERATIONS.md`.

## 10. Remaining limitations and configuration required from the owner

1. **API key not configured** — the authenticated `/api/v1` interface (verified/securityGrade/minSecurityScore filters, usage stats) is unavailable; the system runs the documented public Registry fallback. Owner action: set `SKILLSDIRECTORY_API_KEY` in `.env` (free key; no purchase). Everything else works today and is verified.
2. **Free-tier data limits** — without a key (and even with it), security grades/stars/full content are paid fields; candidates land as unverified and require static review before any proposal. This is inherent to the free plan and handled honestly by the gate.
3. **Windows environment** — the new modules are pure TypeScript + Prisma and run under Bun/Node on Windows like the rest of the app, but, as with prior Windows scripts in this project, they were **not executed on a Windows machine in this session** (sandbox is Linux). Honest limitation carried over from the previous report.
4. **Git branch/PR pipeline** — still BLOCKED as before: no GitHub token with write scope exists in this environment; proposals terminate at the owner-approval stage of the existing lifecycle (unchanged, honestly recorded).
5. **LLM/Telegram/Docker integrations** — remain untested due to missing credentials (carried over; unchanged).
6. **Live-run candidates** — 22 unverified candidates sit in `PENDING_EVALUATION`; the next step is static source inspection (owner-gated), NOT installation. Nothing has been installed, assigned or approved.
7. **Daily budget behaviour** — first discovery after a fresh deployment will consume ~10–15 requests; steady-state weekly cost is ≤11 requests per cycle; the 80/day ceiling is shared and enforced regardless.
