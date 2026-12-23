# SECURITY_AND_RISK.md

Audit date: 2026-12-18.

## Safety invariants

- Paper trading is the default. Live trading is disabled (`LIVE_TRADING_ENABLED=false`, `ENABLE_LIVE_ORDER_EXECUTION=false`).
- Deterministic Python computes risk, charges, sizing, Greeks; LLMs never authorize execution.
- No agent or MCP tool may bypass the risk engine or owner approval.
- Risk Manager stays independent of LLM decisions.

## Integration security

- Upstream `vendor/quantdinger` kept untouched; Apache-2.0 attribution preserved.
- Adapter only reads files as text; never executes imported code.
- Sync Center: license gate (ALLOWED/REVIEW/BLOCKED), security screen (secret files, install scripts, binaries), path-traversal guard, file/size caps, commit pinning, SHA-256 integrity, owner-only API, audit log.
- Repository credentials read from env only; never exposed to UI.

## MCP security

- READ-only default; BACKTEST/WRITE independent with approval; TRADE permanently disabled.
- Tool invocations gated and logged; mutating tools require idempotency key.
- Live server connection requires `QUANTDINGER_BASE_URL` / `QUANTDINGER_AGENT_TOKEN` in env; never committed.

## QuantDinger dependency risk

- Full Flask stack includes TA-Lib, akshare, litellm, etc. Not installed in this phase. Installing needs resource and license review on constrained hardware.
- Hosted services may bill; no paid service is made mandatory.

## Known gaps

- Malware scanner and automated prompt-injection scan of imported skill text: NOT implemented (manual review).
- Live broker adapter: NOT implemented (requires broker selection + credentials).
- No secrets committed in this cycle.

## Checks

- `bun scripts/test_repo_sync.ts` (33) covers license/security/rollback gates.
- `engine/tests/test_mcp_registry.py` (8) covers scope/approval/trade-disabled.
- `engine/tests/test_quantdinger_adapter.py` (7) covers provenance/license/adaptation.
