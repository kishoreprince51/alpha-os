# FEATURE_GAP_REPORT.md — Alpha OS feature gaps

Audit date: 2026-12-18. Status legend: IMPLEMENTED / PARTIAL / ABSENT / BLOCKED (credentials/infra).

## 1. Already implemented (no gap)

- Authentication and authorization (owner auth, RBAC, rate limits, CSRF).
- Committee decision pipeline + bull/bear debate + red team.
- Independent risk firewall (deterministic).
- Paper trading (accounts, orders, positions, trades, portfolio, reconciliation, forensics).
- Backtesting (entry-day, targets, rule exits, accounting, monthly, transaction costs, verdict classifier).
- Market data adapters + freshness labels + quality validation + MCP.
- Options/F&O research (BS greeks TS+Python, chain metrics, payoff, liquidity).
- Kronos forecasting (surrogate, honest label).
- Quant walk-forward + NO_EDGE verdict + ModelRun.
- ML pipeline (training, champion/challenger, tournament) — demonstrated.
- AI agent office (agents, SSE, meetings, noticeboard, scheduler).
- Telegram (outbound + partial inbound).
- Skills manager (discovery, registry, evaluation, gaps, audit).
- Audit logging, budget, ledger, approvals.
- Database (85 models, migrations, health check).
- API (93 routes, 137 handlers).
- Tests (API 54/54, engine pytest, TS clean, build success, E2E harnesses).

## 2. Partial gaps

- Telegram inbound owner commands: outbound works; polling/command router partial.
- UI for new analytics (portfolio lab, diagnostics, reconciliation): API/engine ready, UI missing.
- Observability: health endpoint only; no OTel/Prometheus/Grafana.
- Security scanning in CI: not wired.
- NSE historical import (bhavcopy) pipeline: adapters exist, full pipeline partial.
- Live data classification honesty: labels exist; no authorized live feed (by design).
- Backups: script only; tested restore not implemented.
- Durable worker loop: in-process scheduler; lease/recovery planned.

## 3. Absent gaps

- Indian broker adapter (abstract interface not implemented).
- Indian market data engine full pipeline (lot sizes, expiry calendars, bhavcopy, corporate actions, reconciliation) — partial.
- SMC analysis (BOS, CHoCH, order blocks, FVG, liquidity sweeps) — absent.
- Sector strength / fundamental scoring full — partial.
- Pine-style Python strategies / broker emulation — absent.
- Bar replay / drawing tools / screeners / alerts — partial.
- Repo knowledge graphs — absent (optional).
- CI security scanning — absent.
- Tested backup/restore — absent.

## 4. Blocked gaps (credentials/infra)

- Live broker connection (no broker account/KYC/API).
- Authorized live market data (no entitlement).
- Telegram bot token (not configured).
- SkillsDirectory API key (not configured).
- LLM provider (none configured; deterministic mode works).
- Kronos weights (not downloaded; surrogate used).
- Docker daemon (image build not tested).
- Security scanners (not installed).

## 5. Priority

P0: broker adapter abstract interface (design), market data honesty (done), risk firewall (done), auth (done).
P1: SMC analysis, Telegram inbound, UI analytics screens.
P2: observability, CI scanning, backups, durable workers.
P3: Pine strategies, bar replay, knowledge graphs (optional).

## 6. Conclusion

Core platform is implemented and tested. Remaining gaps are either credential/infrastructure-blocked or P1/P2/P3 enhancements. No P0 code blockers remain except broker adapter design, which requires broker selection and official docs.
