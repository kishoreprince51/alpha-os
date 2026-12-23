# Changelog

**Date:** 2026-12-22

## Cumulative remediation

- AOS-01: paper charges normalization + validation (engine/alpha/paper.py).
- AOS-02: Windows installer rewrite (scripts/windows/install_windows.bat).
- AOS-03: engine mode contract cli/http only (src/lib/engine.ts).
- AOS-04: build + standalone asset copy (package.json, scripts/copy-standalone-assets.mjs).
- AOS-05: rate limiting hardening (src/proxy.ts).
- AOS-06: production auth fail-closed (src/lib/auth-config.ts, src/proxy.ts).
- Authorization gateway: server-side, fail closed (src/lib/governance/authorization-gateway.ts).
- db_migrate: empty-DB backup non-fatal; backupTables >= sourceTables.
- ensure_env: points ENGINE_PYTHON at venv; adds missing keys.
- Reports: 8 → 12 (added PLAYWRIGHT_E2E, DATABASE_RELIABILITY, PERFORMANCE_TEST, FINAL_BLOCKER_REGISTER).

## This session

- Verified tsc (exit 0), build (exit 0), migration (idempotent), auth flow, paper order risk gate.
- Ran bun audit (5 vulns) and pip-audit (9 vulns, setuptools only).
- Engine tests: 29 + 95 passed.
- No application source changes this session.