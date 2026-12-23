# SYNC_SECURITY_POLICY.md

Audit date: 2026-12-18.

## Controls implemented

- **Repository allowlist**: preconfigured sources + any owner-added `owner/name`; URL is validated by `parseRepoInput` and only GitHub URLs are accepted.
- **Source verification**: GitHub API metadata + default branch + commit SHA captured.
- **License scanning**: `licenseVerdict` — ALLOWED / REVIEW / BLOCKED. Missing license blocks sync. Unknown license with LICENSE file needs manual review. AGPL needs review.
- **Dependency license scanning**: per-repo `LICENSE` presence screened; deeper manifest scan is manual.
- **Secret scanning**: `securityScreen` flags `.env`, private keys, credential files, `.pem`, `.key` as RISK.
- **Static analysis / risky files**: flags install scripts, shell scripts, binaries as REVIEW.
- **Sandboxing**: synchronized files are stored as text snapshots; no code is executed. Install scripts and hooks are never run during sync.
- **Commit pinning**: snapshots are keyed by commit SHA; content SHA-256 stored per resource.
- **File integrity**: path traversal is blocked (`..` replaced, dest must stay inside resource dir); file caps: ≤120 files, ≤256KB each, ≤200 in commit.
- **Audit trail**: every action calls `audit(...)`; sync runs are stored in `data/sync/store.json`.
- **Auth**: API route is protected by `ownerGuard()`.
- **Secrets**: GitHub token read from env only; never returned to the UI.

## License policy

- Do not copy code from reference-only or unlicensed projects.
- Public accessibility is not permission to redistribute.
- Parent MIT does not automatically cover third-party community code (e.g. per-script Pine rights).
- Preserve attribution and original notices.

## Known limits (honest)

- Malware scanning and full static analysis are not wired yet.
- Skill instruction text is not automatically scanned for malicious prompts; manual review required.
- Dependency-license manifest parsing is not implemented.

## Status

Core gates implemented and tested. Advanced scanners pending.
