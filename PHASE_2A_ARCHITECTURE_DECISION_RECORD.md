# PHASE_2A_ARCHITECTURE_DECISION_RECORD.md

Date: 2026-12-20

## Decision
Approve ONLY an isolated, one-way proof of concept for NautilusTrader 2.0.0rc11. No production integration, no live trading, no writes to Alpha OS ledgers.

## Constitution (non-negotiable)
Alpha OS remains sole authority for capital (including the immutable owner limit, e.g. ₹1,000), balance, portfolio/positions, OMS, risk enforcement, strategy approval, paper/live authority, broker execution and audit trail. No framework may create a competing ledger, OMS or risk manager, or execute broker orders independently.

## Integration boundary (one-way)
```
Alpha OS config + permitted historical data (with provenance labels)
  -> export request (JSON/CSV, read-only from Alpha side)
  -> isolated NautilusTrader service (WSL2 Ubuntu, Python 3.14.4, venv)
  -> simulation (SIMULATION_ONLY)
  -> exported result JSON (contract in NAUTILUS_ADAPTER_CONTRACT.md)
  -> Alpha OS validation and evidence evaluation
```
NautilusTrader never writes to the authoritative DB. Alpha OS pulls results and verifies them.

## Alternatives
- Keep existing Python 3.11 kernel only: no change.
- Vendor Nautilus into production: rejected (Python 3.13+ requirement, LGPL, no need).
- Integrate as isolated external engine: chosen for the PoC.

## Consequences
- Additional isolated environment (~326 MB venv) in WSL, not in production image.
- Version 2.0.0rc11 is a release candidate; latest stable on PyPI is 1.231.0. Production use needs a stable release and separate review.
- Any future Phase 2B requires owner approval.
