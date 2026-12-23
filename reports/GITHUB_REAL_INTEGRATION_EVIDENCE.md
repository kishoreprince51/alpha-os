# GITHUB REAL INTEGRATION EVIDENCE

**Date:** 2026-12-06

## Status: BLOCKED (no live credentials)

No real GitHub integration was executed in this remediation. Evidence present is
mock-only.

## What is evidenced (mock)
- `scripts/test_alpha3_e2e.mjs` spins up a mock GitHub API on `127.0.0.1:8891`
  serving 9 repos with trees and READMEs; discovery, evaluation, gap analysis,
  training, proposal and approval flows all run against it.
- `reports/evidence/github-metadata.json` — captured metadata snapshot.

## What is NOT evidenced
- Live `api.github.com` requests, real rate-limit handling, real license/SPDX
  detection, real README parsing, real search pagination.
- GitHub authentication (token/OAuth) — none configured.

## To unblock
1. Provide a GitHub token (read-only, public repos) via env var.
2. Re-run discovery against live `api.github.com`.
3. Record real repo count, evaluation scores and any rejections.

Until then, all GitHub claims are MOCK/contract-only.
