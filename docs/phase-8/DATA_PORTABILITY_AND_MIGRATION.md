# Data Portability and Migration — Alpha OS

**Date:** December 25, 2026

## Overview

Authorized export and import of Alpha OS data in CSV and JSON formats.

## API

- `GET /api/ops/export?entity=X&format=Y` — Export data
- `POST /api/ops/export` — Validate import (dry run)

## Exportable Entities

1. trades (paper trades)
2. ledger (capital ledger entries)
3. positions (paper positions)
4. strategies (strategy records)
5. scanner_definitions (scan definitions)
6. backtest_runs (backtest results)
7. research_reports (market reports)
8. knowledge_documents (knowledge documents)
9. audit_log (audit entries)
10. watchlist (scan definitions as watchlist)
11. agent_tasks (agent task logs)

## Export Features

- JSON format with schema version and checksum
- CSV format with formula-injection protection
- Owner authentication required
- Manifest with record count and checksum
- Maximum 10,000 records per export

## Import Validation

- Dry-run validation only (no data written)
- Duplicate ID detection
- Schema version checking
- Record count reporting
- Error reporting

## Security

- Owner authentication required
- Formula injection protection in CSV (prefixes =, +, -, @ with quote)
- No cross-user data exposure

## Remaining Work

- Actual import (write) not implemented (validation only)
- Schema migration for imports not implemented
- Original file export for uploaded documents not implemented