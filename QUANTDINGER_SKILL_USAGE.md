# QuantDinger Skill Usage Record

Audit date: 2026-12-18. This file records only skills that were actually present-read and used.

## 1. Skill discovery (actual result)

| Location | Found |
|---|---|
| `.agents/skills/` | 18 project skills |
| `.agent/skills/` | Does not exist |
| `.claude/skills/` | Does not exist |
| `.codex/` | Does not exist |
| `.github/` | Does not exist |
| `AGENTS.md` | Present (project instructions) |
| `~/.agents/skills/` | Global: `browser-use`, `context7-mcp`, `reverse-engineer-anything` |
| Freebuff account skills | Available to the coding agent (e.g. `brainstorming`, `systematic-debugging`, `verification-before-completion`); not needed for this audit |

Project skills discovered (18): `backtest-cost-modeling`, `factor-discovery-and-validation`,
`financial-feature-engineering`, `market-lab-strategy-integration`, `market-regime-detection`,
`ml-strategy-research`, `model-registry-and-drift`, `nse-strategy-adaptation`,
`options-strategy-validation`, `pynecore-strategy-integration`, `quantdinger-strategy-library`,
`quantdinger-strategy-v2-porting`, `strategy-catalog-ingestion`, `strategy-diversification`,
`strategy-evolution`, `strategy-meta-labeling`, `strategy-source-license-audit`,
`walk-forward-and-purged-validation`.

## 2. Skills read and used in this audit

| Skill | Where used | How it was followed |
|---|---|---|
| `strategy-catalog-ingestion` (project) | Phase 1–2 catalog ingestion | Used official public catalog pages + local repository only; recorded per-item provenance, license, market, timeframe; no fabricated entries or performance |
| `quantdinger-strategy-library` (project) | Source handling and market classification | Used official catalog/repo; kept per-item records; did not mark any crypto strategy NSE-ready without validation |
| `strategy-source-license-audit` (project) | Phase 10 license audit | Checked root LICENSE and per-library `LICENSE.txt`, SPDX/per-file headers, dependency licenses, recorded verdict `COMPATIBLE_WITH_ATTRIBUTION`; did not copy unlicensed code |
| `quantdinger-exhaustive-catalog-audit` (new, created this audit) | Phases 1–3 | Created and followed: throttled catalog fetch, pagination discovery, detail parsing, AST/static analysis, one primary status, reconciliation |
| `strategy-coverage-testing` (new, created this audit) | Phase 8 | Created and followed: automated completeness tests for counts, IDs, statuses, reconciliation, fields, manifest hashes and honest agent coverage |

## 3. Project skills available but not read/used in this session

`backtest-cost-modeling`, `factor-discovery-and-validation`, `financial-feature-engineering`,
`market-lab-strategy-integration`, `market-regime-detection`, `ml-strategy-research`,
`model-registry-and-drift`, `nse-strategy-adaptation`, `options-strategy-validation`,
`pynecore-strategy-integration`, `quantdinger-strategy-v2-porting`, `strategy-diversification`,
`strategy-evolution`, `strategy-meta-labeling`, `walk-forward-and-purged-validation`.

These are relevant context for future integration phases (e.g. `nse-strategy-adaptation` for the
queued Indian adaptation work, `walk-forward-and-purged-validation` for ML research), but they
were not invoked as procedures in this audit and are not claimed as used.

## 4. Global/account skills

`browser-use`, `context7-mcp`, `reverse-engineer-anything`: not used (no browser session, no MCP
lookup, no binary reverse engineering). No other global skill was claimed.

## 5. New skills created and why

| Skill | Justification |
|---|---|
| `.agents/skills/quantdinger-exhaustive-catalog-audit/SKILL.md` | No existing skill covered dynamic pagination + detail fetch + per-item status classification + reconciliation for the full QuantDinger catalog |
| `.agents/skills/strategy-coverage-testing/SKILL.md` | No existing skill defined automated completeness/reconciliation tests for a strategy/indicator coverage audit |
