# Remaining Work Register

Date: 2026-12-26.

| Batch | Phase | Scope | Status | Remaining work |
|---|---|---|---|---|
| 1 | 0–1 | Skill orchestration and engine smoke test | DONE | Session natural-expiry test; CI verification of smoke step |
| 2 | 2 | Backtesting Laboratory | NOT DONE | Verify dataset provenance in UI, ₹1,000 capital enforcement in backtest config, downloadable report, full trade ledger display, comparison UI, accounting invariant tests, browser E2E |
| 3 | 3 | Strategy Tournament | NOT DONE | Real multi-strategy comparison on common dataset, persistence, out-of-sample/walk-forward, overfitting warnings, API, UI, tests |
| 4 | 4 | Frontend engine integration | NOT DONE | Screens for replay, vectorized, vectordb, QuantDinger (`/api/qda`, `/api/qdp`), tournament; loading/empty/error states; pagination; responsive; browser E2E |
| 5 | 5–6 | Security, capital constitution and quant gaps | PARTIAL | Full app security audit; DB/backup encryption and recovery-config rotation; session/CSRF/ACL regression suite; concurrent ₹1,000 capital tests across accounts and paper orders; full MTF alignment, forensic journal, validated margin rules, QuantDinger execution boundaries |
| 6 | 7–8 | Windows, Tauri and CI/CD | PARTIAL | Windows runtime verification, Tauri build, clean install/migration/backup checks; Python dependency lock and audit, secret/container scanning, license inventory, coverage reporting; verify CI runs on latest commit |
| 7 | 9–10 | Documentation and final release audit | NOT DONE | Reconcile README, IMPLEMENTATION_STATUS, FEATURES, API/ARCHITECTURE/SECURITY docs; remove stale scaffold claims; run full final verification and publish three final reports |

## Known baseline defects not fixed in Batch 1

- `README.md` still marks Backtesting Lab and Strategy Tournament as scaffolds and lists lite MTF/forensics/F&O margin as not built.
- Vector retrieval exists in two separate systems: `src/lib/knowledge/*` (SQLite RAG, default for Knowledge Center) and `engine/alpha/vectordb.py` (JSON TF-IDF store behind `/api/vectordb`). Both are labelled; no silent switch. Integration decision is pending.
- `OwnerRecoveryConfig` uses legacy `v1` AES-GCM keyed from `AUTH_SESSION_SECRET` without rotation. Telegram tokens use the newer key-ring module.
- SQLite database, backups, RAG documents/vectors, ledger and audit logs are not encrypted at rest.
- `engine/requirements.txt` uses unpinned `>=`; no Python lockfile.
- Full pytest requires `optuna` and `duckdb`, not installed in this sandbox; `test_quantdinger_exhaustive_audit.py` had 2 failures.
- Docker daemon, `gitleaks`, `trivy`, `osv-scanner`, `semgrep`, `pip-audit`, `gh` and Windows are unavailable in this environment.
