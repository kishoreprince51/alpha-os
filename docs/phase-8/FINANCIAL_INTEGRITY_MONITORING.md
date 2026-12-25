# Financial Integrity Monitoring — Alpha OS

**Date:** December 25, 2026

## Overview

Independent monitoring of financial data integrity. Checks for duplicate transactions, missing ledger entries, balance discrepancies, position validity, capital limit compliance, and charge completeness.

## API

- `GET /api/ops/integrity` — Run all integrity checks
- `POST /api/ops/integrity` — Re-run checks (action=run_all)

## Checks Implemented

1. **Duplicate paper trades** — Detects duplicate order references
2. **Trade/position consistency** — Compares trade count vs position count
3. **Capital ledger entries** — Verifies ledger entries exist across accounts
4. **Position validity** — Checks for non-finite values in positions
5. **Capital limit compliance** — Verifies invested capital within limits
6. **Charge completeness** — Checks for missing/zero charges on trades
7. **Audit log integrity** — Verifies audit trail exists

## Critical Safety Rules

- Never bypass Risk Gateway
- Never weaken Capital Constitution enforcement
- Never enable live execution
- Never place real broker orders during tests
- Never silently modify financial records
- Financial corrections use auditable correction entries

## Reconciliation Workflow

Every discrepancy creates an auditable incident with:
- Detection time
- Affected account/position
- Expected vs observed value
- Discrepancy amount
- Severity
- Evidence
- Resolution status

## Remaining Work

- Independent reconciliation from primary calculation path not yet implemented
- Strategy-level profitability monitoring not yet implemented
- Agent-level attribution not yet implemented