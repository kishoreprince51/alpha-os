# SKILLS MANAGER OPERATIONS — Project Alpha OS

**Owner of this runbook:** Dr. Nandini (Skills Development & Enablement Manager) · **Human approver:** the Owner

## Daily operations (automatic)

- 07:30 IST: workforce health check — registry rebuild, broken-evidence detection, critical-gap Telegram alert.
- Failure behaviour: the tick retries on the next 15-minute cycle (a `FAILED` run does not satisfy its dedupe key); after 2 consecutive failures the owner gets a Telegram alert and the failure lands in `AuditLog`.

## Weekly / monthly / quarterly (automatic)

- Monday 07:30 IST: GitHub discovery cycle (`runDiscovery("SCHEDULED")`) — rate-limit aware; set `GITHUB_TOKEN` for 5000 req/h.
- Month start: full workforce audit snapshot (`MONTHLY_AUDIT`).
- Quarter start: capability review (`QUARTERLY_REVIEW`).

## Manual operations

| Task | Command / action |
|---|---|
| Run an audit now | Skills Intelligence Centre → "Run workforce audit", or `POST /api/skills {"action":"run_workforce_audit","kind":"ON_DEMAND"}` |
| Force weekly discovery | Centre → "Weekly GitHub discovery", or `kind: "WEEKLY_DISCOVERY"` |
| SkillsDirectory discovery cycle | Centre → "SkillsDirectory discovery", or `POST /api/skills {"action":"sd_discover","mode":"SD_MANUAL"}` (30-min dedupe; ≤11 requests from the shared 80/day ceiling) |
| Regenerate skill reports | Centre → "Regenerate skill reports", or `POST /api/skills {"action":"sd_reports"}` — writes the 5 DB-driven reports into `docs/` |
| Check SkillsDirectory quota | Centre widget, `GET /api/skills` → `skillsDirectory`, or `docs/api_usage_and_quota_report.md` |
| Rebuild registry + docs | `bun scripts/build_skills_registry.mjs` (run **after** tests pass) |
| Record an employee gap | `POST /api/skills {"action":"propose_employee_upgrade","employeeId":"fundamental_analyst","capability":"Valuation ratios (PE/PB/ROE)","recommendedResource":"…"}` |
| Approve/reject an upgrade | existing proposals flow (`submit_approval` → OwnerApproval → decide) — owner-only |
| Rollback a deployed skill | Centre → rollback action (`rollbackUpgrade`) |
| Inspect history | `WorkforceAuditRun` rows (dashboard "Latest audit"), `AuditLog` room, `docs/SKILLS_UPGRADE_HISTORY.md` |

## Configuration

- `SKILLS_HEALTH_HOUR_IST` (default 7) — daily audit hour.
- `GITHUB_TOKEN` (optional) — raises GitHub search quota; never logged.
- `SKILLSDIRECTORY_API_KEY` (optional) — enables the authenticated SkillsDirectory `/api/v1` interface (free plan: 100/day documented, Project Alpha ceiling 80/day shared, 20 reserved). Without it the system runs the documented public `/api/registry` fallback. Server-side env only: never hardcoded, never exposed to the frontend, never logged; blank placeholder in `.env.example`.
- `SD_DAILY_CEILING` (optional) — may only LOWER the 80/day ceiling, never raise it.
- `SD_API_BASE` (optional) — mock base for tests.
- Scheduler runs in-process at boot (`instrumentation-node.ts`); it is idempotent per process and unref'd so it never blocks shutdown.

## Verification commands

```bash
bun --conditions=react-server scripts/test_skillsdirectory.ts    # 21 checks (mock server, zero real quota)
bun --conditions=react-server scripts/test_skills_manager.mjs   # 24 checks
bun scripts/build_skills_registry.mjs                            # registry + docs
python3 -m pytest engine/tests -q                                # engine tests (unchanged)
```

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| Dashboard shows "Workforce audit unavailable" | registry build failed (e.g. new roster role without mapping) | add the role to `ROLE_SKILLS` in `src/lib/skills/registry.ts`; the builder refuses to ship partial audits |
| Audit `status=FAILED` with GITHUB_RATE_LIMIT | unauthenticated quota | set `GITHUB_TOKEN` or wait for the hourly window; the run retries next tick |
| SkillsDirectory requests paused | daily ceiling (80) reached or the API returned 429 | wait for midnight-UTC reset; the ledger (`SdQuotaDay`) resumes automatically; never bypass the controller |
| `MISSING_API_KEY` errors | no `SKILLSDIRECTORY_API_KEY` | expected in fallback mode — v1 calls fail fast with zero network use; registry searches continue |
| Discovery stored 0 candidates | live registry matches ALL query words | fixed 2026-11-29 (single-keyword queries); verify via the run log on the DiscoveryRun row |
| Telegram alerts absent | bot not configured | expected and honest (`notified=false` recorded); configure the bot in Settings → Telegram |
| A skill shows UNVERIFIED | its test suite was not run on this machine | run the suite, then rebuild the registry |
