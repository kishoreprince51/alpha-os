# SKILLS SECURITY POLICY — Project Alpha OS

**Effective:** 2026-11-29 · **Enforcement:** application code + API authorization + tests (`scripts/test_skills_manager.mjs`)

## Permission matrix — Skills Development & Enablement Manager

| Capability | Verdict | Enforced by |
|---|---|---|
| Read project code, employee configs, skill registry | ALLOWED | `permissions.isAllowed` |
| Search public GitHub / inspect package metadata | ALLOWED | `github.ts` (read-only endpoints, rate-limit aware) |
| Run approved scanners/tests, generate reports | ALLOWED | local, sandboxed script execution |
| Create draft proposals / isolated branches | ALLOWED | manager module (no deploy rights) |
| Notify CEO/owner (incl. Telegram) | ALLOWED | `sendTelegram("SKILLS", …)` |
| Place trades / submit orders | **DENIED** | `assertAllowed` throws; paper-order sources are `MANUAL | RECOMMENDATION | RISK_EXIT` only |
| Enable live trading / modify kill switch | **DENIED** | `assertAllowed`; live execution disabled in code |
| Modify risk limits / auth rules / protected CI | **DENIED** | `assertAllowed` |
| Access broker secrets / user credentials | **DENIED** | manager has no secret path; secrets live only in server `.env` |
| Merge own pull request / grant itself permissions | **DENIED** | `assertAllowed`; owner-only decision records |
| Execute arbitrary GitHub code | **DENIED** | only inspection + evaluation metadata is fetched |

These sets are unit-tested in both directions: every allowed capability must be allowed, every forbidden one must throw (`PermissionDeniedError`).

## Supply-chain safety

- Discovery fetches **metadata only** (repo JSON, tree listing, README) — never clones or runs repository code.
- `screenTreeSecurity` flags install-script manifests, workflow `curl | sh` patterns and committed secret-like files; findings feed the evaluation score.
- Licence gate: `licenseVerdict` — copyleft (GPL/AGPL/SSPL) → DENIED; permissive → ALLOWED; ambiguous/Commons Clause/unverified → REVIEW. A DENIED licence can never become an upgrade proposal.
- No tokens in code or logs: `GITHUB_TOKEN` is optional, read from env, never echoed; the registry stores only public metadata.

## Trading safety invariants (tested)

- Paper trading is the only execution path; live order execution stays disabled in code.
- Invalid/stale market data quarantines and cannot fill orders (market-data suite t44/t59).
- Deterministic risk gate + owner budget gate precede every entry; the kill switch overrides everything (Python risk suite).
- Research/skills agents are structurally outside the order-source union.

## Auditability

Every audit run, gap record and proposal decision is written to `WorkforceAuditRun` / `SkillGap` / `UpgradeProposal` / `AuditLog` with actor `AGENT:SKILLS_DEV_MANAGER` — the trail is append-only and queryable from the Audit room.
