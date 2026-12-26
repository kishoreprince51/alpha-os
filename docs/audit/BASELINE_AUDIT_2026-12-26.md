# Alpha OS — Baseline Repository Audit (Phase 0–1)

Date: 2026-12-26. Repository: `kishoreprince51/alpha-os`. Branch: `freebuff/069bc68441ae0caa353c2123`.

This report records the verified baseline before remediation. Claims were checked against code, tests and GitHub Actions data; they were not accepted from prior reports.

## 1. Git and working-tree baseline

- Latest remote `release/github-publication` SHA at audit start: `c8c82433e2ae4d05e8a4106cfb0c0ea2325b8ab0`. Latest remote commit: E2E design screenshots.
- Local branch SHA at audit start: `11cae237e87077be6e21c47fb6b9b3ba8576fd69` (RAG documentation commit). It was 14 commits ahead and 4 commits behind the remote release branch.
- Remote commits merged into the audit branch, with conflicts resolved:
  - `43fd2a6` QuantDinger inventory API/CLI/page.
  - `9849768` native event-driven replay engine (`engine/alpha/replay/*`), paper broker adapter, owner-level capital cap (`src/lib/capital/owner-constitution.ts`, `ledger.ts`), SMC look-ahead test, remediation report.
  - `c8c8243` E2E design screenshots.
- Merge conflicts: `src/lib/broker/adapter.ts` (kept remote paper adapter), `src/lib/capital/ledger.ts` (kept remote limit constant; restored missing `MAX_VIRTUAL_CAPITAL_INR` export after auto-merge lost it), `engine/tests/test_smc.py` (kept both look-ahead tests).
- Pre-existing uncommitted files from another session were preserved and not committed: `package.json`, `bun.lock`, `temporal/`, `reports/e2e_rag/drawdown-guard-policy.md`, `reports/e2e_rag/rag_state.json`.

## 2. Skill orchestration (Phase 0)

No skill-invocation tool was available in this environment; the orchestrator guidance was applied manually. Recursive invocation was not attempted.

| Skill | Status | Note |
|---|---|---|
| mandatory-skill-orchestrator | READ | Cloud skill and local `SKILL.md` read; applied manually, not invoked. |
| unified-senior-engineer | READ | Cloud skill read in full (811 lines). |
| python-backend | READ | Cloud skill read. |
| advanced-systems-engineering | DISCOVERED | Local file only; not read. Cloud lookup unavailable. |
| security-engineering | DISCOVERED | Local file only; not read in this pass. Cloud lookup unavailable. |
| performance-engineering | DISCOVERED | Local file only; not read. Cloud lookup unavailable. |
| production-operations-engineer | DISCOVERED | Local file only; not read. Cloud lookup unavailable. |
| fullstack-production-engineer | DISCOVERED | Local file only; not read. Cloud lookup unavailable. |
| github-repo-polish | DISCOVERED | Local file only; not read. Cloud lookup unavailable. |
| grill-with-docs | DISCOVERED | Local file only; not read. Cloud lookup unavailable. |

No skill is marked INVOKED, WORK COMPLETED or VERIFIED.

## 3. CI baseline (GitHub Actions API)

- Run `52002426163` on `release/github-publication` at `c8c82433`: success, 2026-12-26T20:13:12Z.
- Run `52002297328` at `9849768d`: success.
- Run `52000206021` on `freebuff/069bc68441ae0caa353c2123` at `b7a3247`: failure. Python engine, bun audit, auth/API/security, TypeScript/build and ESLint jobs passed. Browser E2E failed at `Run Vector RAG browser E2E (upload, retrieval, citations, CEO agent, permissions)`; fix commit `4ef7147` was after this run.
- No run existed for `11cae23` at audit time. PR #1 (head `11cae237`, base `9d6c2c43`) reported unknown mergeability.
- CI triggers: push and pull_request for `master`, `main`, `release/**`, plus `workflow_dispatch`. The CI workflow has no coverage reporting, no Python lock/audit, no secret scanner (Gitleaks), no container scanner (Trivy), no Semgrep and no Dependabot configuration.

## 4. Local checks at baseline

| Check | Result |
|---|---|
| `bunx tsc --noEmit` (pre-merge) | exit 0 |
| `bun run lint` | exit 0, 7 warnings, 0 errors |
| `bun audit` | "No vulnerabilities found" |
| `engine && python3 -m pytest tests/ -q` | exit 2, collection blocked: `optuna`, `duckdb` not installed; `pip install -r engine/requirements.txt` refused by PEP 668 |
| pytest ignoring the two modules needing missing packages | 590 passed, 9 skipped, 2 failed (`test_quantdinger_exhaustive_audit.py`, before merge) |
| Docker build/run | not run: no Docker daemon in sandbox |
| External scanners (`gitleaks`, `trivy`, `osv-scanner`, `semgrep`, `pip-audit`, `gh`) | not installed |

After the remote merge, pytest (same two ignores) gave 630 passed, 9 skipped, 2 failed (`test_quantdinger_exhaustive_audit.py::test_sources_exist_syntax_valid_and_chart_only` and `test_source_manifest_matches_files`).

## 5. Finding register

| Finding | Claimed status | Verified status | Evidence | Severity | Action |
|---|---|---|---|---|---|
| Alpha software / production readiness | Prior reports claim broad readiness | Verified NOT production ready: conflicting status docs, no backup encryption/restore proof, no Python lock/SCA, full pytest has failures, Docker unverified | README, FEATURES.md, `reports/ALPHA_OS_AUDIT_REMEDIATION_REPORT.md`, CI and test results above | High | Report NOT RELEASE READY; keep paper-first |
| Native encryption and access-management gaps | Claimed gap | Verified: only 3 recovery-config fields encrypted (`v1` format, key derived from `AUTH_SESSION_SECRET`, no key rotation); SQLite, RAG documents/chunks/vectors, financial records, audit logs, backups plaintext. Auth gates exist (ownerGuard, HMAC sessions, CSRF, rate limits, fail-closed production secret check) | `src/lib/auth/recovery-config.ts`, `src/lib/auth.ts`, `src/proxy.ts`, `prisma/schema.prisma` | Critical | Partial fix: Telegram tokens now AES-256-GCM with key ring + rotation; full DB/backup encryption open |
| Telegram token lifecycle and rotation | Claimed gap | Verified: `TelegramConfig.botToken` and `CompanionBotConfig.botToken` stored plaintext; disconnect only set `enabled=false` and kept the token. **Fixed in this pass** | `prisma/schema.prisma` lines 570-572, 1105-1117; `src/lib/telegram.ts`; `src/app/api/telegram/route.ts` | High | DONE for field encryption, disconnect revocation and key rotation script; runtime rotation endpoint not added |
| Backtesting Laboratory | Docs call it scaffold | Claim FALSE/OUTDATED: real `/api/backtest`, engine `backtest.py` (811 lines), portfolio engine, UI, verdict/fold tests exist. Still no UI report export, no tick/order-book on bar path | `src/app/api/backtest/route.ts`, `src/components/alpha/backtest-lab.tsx`, `engine/alpha/backtest.py`, `engine/tests/test_backtest*.py` | Medium | Update docs; complete export/journal UI later |
| Strategy Tournament | Docs/UI call it scaffold | Verified PARTIAL/SCAFFOLD: `scripts/strategy_tournament.py` runs only synthetic mock bars, writes JSON, no DB/API/UI real execution | `scripts/strategy_tournament.py`; `StrategyTournament` in `src/components/alpha/intelligence.tsx`; `scripts/seed.ts` marks PENDING | Medium | Deferred to Phase 4 |
| Multi-timeframe engine | Claimed lite | Verified LITE: `multi_timeframe_confluence`, `intraday.py`, resampling and tests; no full 1m/4h streams or entry-zone mapping | `engine/alpha/indicators.py`, `engine/alpha/intraday.py`, `engine/tests/test_intraday.py` | Medium | Deferred to Phase 5A |
| Forensics | Claimed lite | Verified LITE: `engine/alpha/forensic.py` (60 lines) covers expected vs actual, costs, thesis and suggestions only; no immutable/tamper-evident journal | `engine/alpha/forensic.py`, `/api/paper/forensics/route.ts` | Medium | Deferred to Phase 5B |
| F&O margin modeling | Claimed not built | Verified PARTIAL: explicit APPROXIMATION labels; lot/expiry validation fail-closed; no validated SPAN/broker-confirmed margin | `engine/alpha/trade_decision/fno_strategy.py`, `decision_validator.py` | Medium | Deferred to Phase 5C |
| Tick/order-book execution restrictions | Claimed restricted | Bar backtest rejects TICK/ORDER_BOOK explicitly. Remote adds event-driven replay engine (order book L1/L2/L3, matching, queue, latency, slippage, checkpoints) with tests; 48 replay/SMC tests pass. Not verified through API/UI | `engine/alpha/backtest.py`; `engine/alpha/replay/*`; `engine/tests/test_replay_engine.py` | Low | Document as library/replay; wire-up and E2E later |
| Market-data mock and unofficial sources | Claimed mock gaps | Verified PARTIAL controls: labelled MOCK test adapter/seed data; Yahoo labelled UNOFFICIAL, display only, never for orders; provider registry with licence/permission metadata; quality endpoints exist. No validated lawful free historical dataset verified | `src/lib/market-data/*`, `src/lib/prices.ts`, `scripts/seed.ts`, `src/app/api/ops/market-data-quality` | High | Phase 6 open |
| Dependency lockfiles and vulnerability scanning | Claimed gaps | PARTIAL: `bun.lock` tracked, CI uses `--frozen-lockfile`, `bun audit` clean. Python `engine/requirements.txt` uses unpinned `>=`; no Python lock; no OSV/Trivy/Semgrep/Gitleaks/Dependabot/coverage | `package.json`, `bun.lock`, `engine/requirements.txt`, `.github/workflows/ci.yml` | High | Phase 7 open |
| Test counts, coverage, CI execution | Claimed counts in docs | UNVERIFIED/STALE: docs cite old counts; no coverage measured. Local pytest 630 pass/2 fail (2 modules excluded due missing packages); release CI at `c8c8243` passes; RAG E2E CI failure on `b7a3247` fixed after run, new run pending | pytest logs; Actions runs above | Medium | Add coverage + fix QuantDinger test failure in Phase 8 |
| Docker and production deployment hardening | Claimed partial | PARTIAL: non-root `alpha` (uid 10001), healthcheck, frozen lockfile, bound `127.0.0.1`, `no-new-privileges`; missing `read_only`, `cap_drop`, resource limits, secret-file injection, backup encryption/restore. Docker build/run unverified | `Dockerfile`, `docker-compose.yml`, `Caddyfile` | High | Phase 9 open |
| Vector RAG implementation and agent integration | Prior mission claim | IMPLEMENTED on this branch (not on remote release before merge): 112 RAG tests, 128 knowledge, 32 compliance, Playwright 26+4 passed in previous run; evidence in `reports/e2e_rag/` and `docs/knowledge/` | Prior committed reports and artifacts; `src/lib/knowledge/*`, `scripts/e2e_vector_rag*.py` | Info | CI E2E run on merged branch pending |
| Owner-level ₹1,000 virtual capital cap | Remote report says BLOCKED | Claim OUTDATED in latest remote: `owner-constitution.ts` compiles after merge (tsc exit 0) and `allocateCapital` checks cumulative assigned across all paper accounts. The missing `MAX_VIRTUAL_CAPITAL_INR` export was a merge artifact and was restored | `src/lib/capital/owner-constitution.ts`, `src/lib/capital/ledger.ts` | Critical | Re-run capital tests and CI; no bypass found in reviewed path |

## 6. Phase 2 remediation in this pass

Implemented for Telegram bot tokens and companion bot tokens:

- New `src/lib/crypto/field-cipher.ts`: AES-256-GCM, `enc:v1:<keyId>:iv:tag:ct`, AAD binds context and key id, env key ring (`DATA_ENCRYPTION_KEYS` / `DATA_ENCRYPTION_KEY`, `DATA_ENCRYPTION_ACTIVE_KEY`). Missing/invalid keys fail closed; errors contain codes only.
- New `src/lib/telegram-token.ts`: seals on write, reads sealed or legacy plaintext rows (upgrade compatibility), safe hint/protection labels.
- `src/lib/telegram.ts`, `src/lib/companions/telegram.ts`: all outbound/inbound token reads use the helper; sends fail closed with sanitized `FAILED` and never log the token.
- `src/app/api/telegram/route.ts`: `disconnect` now clears `botToken`, `botUsername`, disables polling and writes an audit event.
- New `scripts/rotate_field_encryption.ts`: migrates legacy plaintext rows and rotates sealed rows to the active key; verified against an isolated SQLite DB (migrate 1+1, rotate 1+1, decrypt with new key only, missing-key exit 1).
- New `scripts/test_field_cipher.mjs`: 32 assertions passed. Added to CI in the auth/API/security job.

Full pass evidence: `scripts/test_field_cipher.mjs` 32/0; `bunx tsc --noEmit` exit 0; `bun run lint` exit 0 (7 warnings); `bun run build` exit 0.

Not covered: full SQLite/database encryption, encrypted backups and restore test, recovery-config key rotation and migration to the new key ring, document-level ACL regression tests, prompt-injection tests, session theft/CSRF test expansion.

## 7. Remaining blockers

1. Full Phase 2 security scope (database/backup encryption, recovery-config rotation, extended security tests).
2. Phases 3–6 (tournament, quant completion, market-data validation).
3. Python dependency lock, scanners and coverage (Phase 7–8).
4. Docker build/run, backup restore and deployment hardening verification (Phase 9).
5. Browser E2E and CI verification on the merged branch (Phase 10).
6. Full documentation status reconciliation (Phase 11).

Verdict at baseline: **NOT RELEASE READY**.
