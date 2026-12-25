# Remaining Work — Alpha OS

**Date:** December 25, 2026
**Branch:** feature/alpha-os-futuristic-frontend

## High Priority

1. **Log rotation** — Not implemented. Need bounded log storage with rotation policy.
2. **Scheduled backup integration** — Scripts exist but not integrated into scheduler.
3. **Telegram health alerts** — Integration exists but health alert wiring not verified.
4. **Graceful shutdown** — Process lifecycle not verified.
5. **Cost/resource monitoring** — Not implemented. Requires system metrics collection.

## Medium Priority

6. **MFA implementation** — Not implemented (Phase 6 enhancement).
7. **CSP implementation** — Not implemented (Phase 6 enhancement).
8. **Agent security tests** — Unauthorized tool calls, prompt injection not tested.
9. **Monte Carlo simulation** — Not implemented (Phase 3 enhancement).
10. **Calendar spread strategy** — Not implemented (Phase 3 enhancement).
11. **Parameter sensitivity analysis** — Not implemented (Phase 3 enhancement).

## Low Priority

12. **Docker build verification** — Docker may not be available locally.
13. **Off-device backup test** — Requires external storage.
14. **Browser E2E** — Requires running dev server for new Operations Center.
15. **Accessibility audit** — Not yet run.
16. **Performance benchmarks** — Not yet run.

## Blockers

- LLM provider (ZAI) not configured — CEO chat, Investment Office, Research Committee degraded
- Docker availability unknown
- External storage for off-device backup test not available

## Manual Owner Actions Required

1. Configure LLM provider (ZAI_API_KEY or NVIDIA_API_KEY) for full AI capabilities
2. Set up Telegram bot for notifications
3. Configure off-device backup destination
4. Run Docker build if Docker is available
5. Run browser E2E tests against Operations Center