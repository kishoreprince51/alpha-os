# EXTERNAL INTEGRATION REMEDIATION

**Date:** 2026-12-06

## Status: BLOCKED (credentials absent)

External integrations (Telegram bot token, SkillsDirectory API key, LLM provider
keys, Kronos weights, market-data entitlements, broker credentials, Docker
daemon, security scanners) are not configured in this environment. They remain
contract/mock only.

## What was done
- Mock Telegram API harness (`scripts/test_alpha3_e2e.mjs`) verifies the
  two-way router, approval callbacks, wrong-user denial and replay protection
  against a local mock (`127.0.0.1:8892`).
- Mock GitHub API harness verifies skills discovery against canned repos.
- `.env.example` documents all required flags and keeps live-trading flags false.
- `LLM_PROVIDER=none` path is exercised in the E2E harnesses (no LLM calls).

## What remains BLOCKED
| Integration | Blocker | Required to unblock |
|---|---|---|
| Telegram (live bot) | Bot token + chat id | Owner creates bot via @BotFather, sets `TELEGRAM_BOT_TOKEN` |
| SkillsDirectory | API key | Owner provisions key |
| LLM provider | API key | Owner sets provider key (zai/nvidia/ollama) |
| Kronos weights | Model files | Owner downloads weights |
| Market data (live) | Entitlement | Licensed NSE/BSE feed |
| Broker | Broker selection + algo approval | Phase 10 preconditions |
| Docker | Daemon | Docker host |
| Security scanners | Binaries | CI installation |

## Policy
No mock result is presented as a real integration. Live integrations are
recorded as BLOCKED, not PASS.
