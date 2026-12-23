# PHASE_2A_ROLLBACK_PLAN.md

Date: 2026-12-20

## Scope of Phase 2A changes
- New folder: `experiments/nautilus_poc/` (poc.py, test_poc.py, benchmark.py, throughput.py, fixtures/, out/).
- New documentation files in project root (PHASE_2A_*.md, NAUTILUS_*.md, INDIAN_MARKET_DATA_PROVIDER_MATRIX.md, STRATEGY_VALIDATION_13_STAGE_MAPPING.md).
- Isolated WSL environment: `~/nautilus_poc/venv` and `~/.local/bin/uv`.
- No production source, Prisma schema, migration or DB data changed.

## Rollback steps
1. Delete experimental code and outputs: `rm -rf experiments/nautilus_poc`.
2. Delete Phase 2A documentation files if not wanted.
3. Remove isolated WSL environment: `wsl.exe -d Ubuntu -- rm -rf ~/nautilus_poc ~/.local/bin/uv ~/.local/share/uv ~/.cache/uv`.
4. Verify production untouched: `bunx tsc --noEmit`; check `git status` shows no production source edits; check DB tables unchanged.
5. No database backup restore needed because no DB writes occurred.

## Verification
- Python 3.11 production interpreter remains 3.11.9 and was not modified.
- NSE MCP gateway and existing market-data adapters unchanged.
