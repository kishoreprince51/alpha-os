# Project Alpha OS — Autonomous AI Investment Office

**A multi-agent AI investment research company for Indian markets (NSE/BSE), run by autonomous AI employees: a CEO that assigns research and chairs meetings, analysts that debate, a risk engine no AI can override, human-approved paper trading, and full evidence traceability — observed through an animated virtual office, a live activity timeline, a company noticeboard and a Telegram channel.**

> ⚠ **Compliance-first notice.** This is a research-educational platform for the personal use of a single operator. It is **not investment advice**, not a SEBI-registered Research Analyst/Investment Adviser service, and not a solicitation. Live trading is **disabled in code** until the operator completes the SEBI/broker algo-trading checklist (see `COMPLIANCE_CHECKLIST.md`). All simulated fills are labeled SIMULATED; all synthetic data is labeled MOCK; unofficial Yahoo quotes are labeled UNOFFICIAL and never used for orders.

---

## 0. Security & access

The app enforces **single-owner authentication** on every page and protected API route.

- **First run**: configure `AUTH_SESSION_SECRET` and a one-time `OWNER_SETUP_TOKEN` (each at least 32 characters), then open `/setup`. The server checks the token and atomically creates the single owner; setup never signs in automatically and is permanently locked afterward, including when the owner row is removed.
- **Sign-in**: sign in at `/login` with the owner username and the password chosen during setup; owner email is optional and SMTP is not required. There is **no default account or password**. Passwords are scrypt-hashed (N=2^15, r=8, p=1) and never stored or logged in plaintext.
- **Sessions**: HttpOnly + SameSite=Lax cookies (Secure in production), signed with `AUTH_SESSION_SECRET`, stored as SHA-256 hashes in SQLite, idle/absolute expiry configurable in Settings (remembered sessions default to 7 days idle/30 days absolute; unremembered sessions expire after 12 hours), with active-session listing and remote revocation; logout and password change revoke sessions.
- **Server-side enforcement**: `src/proxy.ts` gates every non-public route at the edge; protected server pages and critical APIs also re-check the session in the database (`ownerGuard()` / page guard), so revocation is immediate and a frontend bypass is impossible.
- **Also enforced**: same-origin mutations only (CSRF defence), per-IP rate limits (committee/scan 10 per 5 min, CEO chat 15 per 5 min, global 5/s sustained), login throttling (8 attempts / 15 min), and `AuthEvent` audit rows for every login, logout, lockout and password change.
- **Password recovery**: SMTP email OTP and Telegram Bot API OTP can be configured from Settings or server-side environment. Recovery contacts must first be verified while signed in. Codes are eight digits, hashed at rest, single-use, expire after five minutes, and are rate limited. Configure steps and provider setup are in [OWNER_RECOVERY.md](OWNER_RECOVERY.md); recovery is unavailable until a provider is configured and a contact is verified.
- **Secrets**: recovery provider credentials saved in Settings are AES-256-GCM encrypted at rest using `AUTH_SESSION_SECRET`; they are never returned by the API. Other provider keys remain in `.env`/environment — never in the repo, client code, logs or LLM prompts. `db/` is gitignored.
- **Local-dev bypass**: `AUTH_DEV_BYPASS=1` skips the login, but only in non-production and only for loopback requests; it is refused on any other host or network path.

## 1. What it does (v2 — the office runs itself)

You are the **owner** visiting your AI research company. You do not operate research tools — your employees do:

1. **The office works autonomously** — a market-aware scheduler has the CEO run the morning briefing (08:00 IST or on boot), monitor significant moves during market hours (convening opportunity-review meetings, max 3/day), publish an end-of-day review, and watch providers/events off hours. Kill switch halts everything.
2. **You observe** — the animated office shows every employee's real state (analysing, discussing, in meeting, error…), real conversations with evidence, and meetings you can replay in full.
3. **The CEO reports** — noticeboard (daily message, events, active research, final recommendations, announcements, daily performance) + Telegram channel + a grounded CEO chat that answers only from company records.
4. **The committee decides honestly** — six deterministic analysts, LLM bull/bear debate with template fallback, binding Python risk gate, red-team veto on hallucination/stale data, traceable BUY / SELL / HOLD / NO_TRADE with full risk framing.
5. **A Kronos forecasting specialist** produces scenario forecasts with uncertainty bands and walk-forward validation, always labelling which backend ran (Kronos-mini vs statistical fallback).
6. **The Investment Office (v4)** — the owner's real capital profile (never assumed; daily check-in at most once), a morning assignment plan per employee that completes only from real execution records, an employee → department → CEO day-end reporting chain, and a CEO memory (SQLite FTS5/BM25 retrieval) that grounds CEO answers in the office's own history.
7. **Nothing trades live** — approvals route through simulated fills with charge/slippage estimates into a paper portfolio, journal and post-trade forensics.

Deep research tooling (scanner, F&O lab, regime monitor, backtests, leaderboard, audit, settings — 16 rooms) lives one level below the office, opened by clicking rooms.

## 2. Quick start (Windows)

```bat
:: one-time install (checks Python 3.11+/Node or Bun, installs deps, seeds the DB, applies office migration)
scripts\windows\install_windows.bat

:: start the platform (Next.js on http://localhost:3000; engine runs CLI-mode by default)
scripts\windows\start_windows.bat
```

Before starting a fresh installation, generate and set two secrets in `.env`:

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

Use one generated value for `AUTH_SESSION_SECRET` and a different one for
`OWNER_SETUP_TOKEN`. Start Alpha OS, open `http://localhost:3000/setup`, and
enter the operator token plus your owner name, username, and chosen login
password. Email is optional, and SMTP is not needed to sign in. The setup token
is not stored; after initialization the app redirects to `/login`, and further
setup attempts are rejected. Keep `AUTH_SESSION_SECRET` stable while recovery
credentials are saved; changing it invalidates sessions and requires recovery
credentials to be re-entered.

Manual steps, if you prefer:

```bash
pip install -r engine/requirements.txt     # Python deterministic engine
npm install                                 # or: bun install
cp .env.example .env                        # set DATABASE_URL / ENGINE_PYTHON if needed
npx prisma generate && bun run scripts/db_migrate.ts                          # create SQLite schema
npm run db:seed                             # generate the MOCK NSE dataset (deterministic)
npm run dev                                 # open /setup for the one-time owner initialization
```

Docker Compose (engine as FastAPI service + app):

```bash
docker compose up --build
```

## 3. The 24 dashboard sections

| Group | Sections |
|---|---|
| RESEARCH | Overview · Market Monitor · Stock Scanner · AI Committee (incl. **Discussion Room** + **Red Team Audit Room** + **Risk Gate** tabs) · Recommendations & Approvals · F&O Research · Event Calendar |
| EXECUTION | Portfolio & Paper Trading (positions/orders/journal/manual) · Risk Management (config + **Capital Survival** + kill switch) |
| INTELLIGENCE | Agent Leaderboard · Regime Monitor · Model Performance · Backtesting Lab (scaffold) · Strategy Tournament (scaffold) |
| SYSTEM | Data Providers · Compliance & Audit · Settings & API Integrations |

## 4. Architecture in one minute

```
Browser (single SPA route) → Next.js 16 API routes (TypeScript)
  ├── Committee orchestrator (LangGraph-style state machine)
  ├── LLM layer: Z.ai GLM | Ollama | none  (strict JSON + circuit breaker + budget)
  └── Prisma → SQLite (single writer)
        ▲
        └── Python engine (engine/alpha/*) via JSON-over-stdio CLI
            (FastAPI transport included: engine/api.py, ENGINE_MODE=http)
```

- **Deterministic core (Python, pytest-tested):** indicators, scanner, **risk engine**, paper fills/charges, quant models with walk-forward validation, regime classifier, Black-Scholes/greeks/payoffs, mock data generator, event proximity, post-trade forensics.
- **Orchestration (TypeScript):** agent state machine, LLM narratives, persistence, audit trail.
- **Single-writer rule:** Python computes; only Prisma writes.
- Full details: `ARCHITECTURE.md`.

## 5. Documentation map

| File | Contents |
|---|---|
| `GITHUB_RESEARCH.md` | Due diligence on TradingAgents, FinRobot, FinRL, Lean, qlib, vectorbt, OpenBB, freqtrade — licenses, maintenance, integration decisions |
| `ARCHITECTURE.md` | Runtime topology, committee graph, data model, security model, v1 limitations ledger |
| `FEATURES.md` | **Implementation status report** — every section & advanced feature: NOT STARTED / IMPLEMENTED / VERIFIED |
| `API_DOCUMENTATION.md` | All 26 endpoints with payloads |
| `RISK_MANAGEMENT.md` | Risk engine contract, defaults, kill switch, prohibited-by-design behaviors, live-trading gate |
| `COMPLIANCE_CHECKLIST.md` | Dated SEBI/NSE/broker compliance dossier + in-product disclaimers |
| `TESTING_REPORT.md` | Actual test results (pytest + API integration + browser E2E) |
| `INVESTMENT_OFFICE_V4.md` | Owner finance, assignments, day-end reporting, CEO knowledge base — the Investment Office v4 delivery report |
| `.env.example` | Configuration template (no real keys, ever) |
| `OWNER_RECOVERY.md` | Owner recovery, free SMTP/Gmail, and Telegram BotFather setup |

## 6. Deterministic risk defaults (all user-editable)

| Limit | Default |
|---|---|
| Max risk per trade | 0.5% of capital |
| Daily loss limit | 1.5% (auto kill switch) |
| Weekly drawdown halt | 6% (auto kill switch) |
| Single-stock exposure | 10% (sizes **down**, never up) |
| Sector concentration | 25% |
| Max open positions / orders per day | 8 / 10 |
| Consecutive losing days → halt | 3 (auto kill switch) |
| Minimum risk:reward | 1.2 |
| High-impact event window (new entries blocked) | 4 h before |
| Leverage | **prohibited in v1** — no code path enables it |

## 7. Engine & model stack

- Python 3.11+ · numpy · pandas · scikit-learn · XGBoost (installed; GBM via sklearn used in committee path) · FastAPI (http transport) · pytest (52 tests).
- Next.js 16 · React 19 · TypeScript · Tailwind 4 · shadcn/ui · Prisma 6 (SQLite) · lightweight-charts (TradingView attribution rendered under every chart) · z-ai-web-dev-sdk (server-only LLM).

## 8. Honest status ledger (v1)

Implemented & verified: committee workflow, risk engine, paper trading, scanner, leaderboard, regime-lite, F&O-lite research/payoff, event calendar, audit trail, kill switch, mock data with labels, unofficial Yahoo quotes with labels.
Scaffolds (documented contracts, not built): backtesting laboratory, strategy tournament scoring, full MTF engine (lite version ships inside committee evidence), full forensics (lite version ships in journal), F&O margin modeling.
See `FEATURES.md` for the complete per-feature status table and `TESTING_REPORT.md` for the exact verification evidence.

## 9. Contributing to yourself

Treat this as a research instrument, not a revenue machine. Optimize for capital preservation, evidence quality, risk-adjusted performance, explainability and regulatory compliance — in that order. Never trade with money you cannot afford to lose.

---

## 2026-12-06 Production Remediation (verified)

- **Backtesting engine rebuilt** (`engine/alpha/backtest.py`): entry-day stop/target evaluation, direction-correct short targets, NEXT_OPEN rule exits (no same-close fills), final-liquidation accounting with the ledger invariant `final == curve[-1] == start + Σ net P&L`, INDEPENDENT vs CONTINUOUS evaluation modes, corrected monthly attribution, liquidity-aware partial fills, explicit execution fidelity (`DAILY_OHLC`/`INTRADAY_BAR` implemented; `TICK`/`ORDER_BOOK` explicitly rejected).
- **Multi-symbol portfolio backtester** (`engine/alpha/backtest_portfolio.py`): shared cash (never negative), position/weight/sector caps, point-in-time membership with DELISTED force-close, portfolio-level stop, turnover. CLI: `backtest.portfolio`.
- **Market-data permissions enforced for real**: per-source purpose filtering (fail-closed for unknown sources) at `GET /api/market-data/consume?kind=bars`; mixed-source backtests rejected (`MIXED_SOURCE_UNSUPPORTED`).
- **Atomic paper fills**: one transaction covers order state + account-scoped position + trade + audit + outbox; duplicate fills are idempotent; `GET /api/paper/reconcile` reports ledger consistency (never auto-repairs).
- **Risk engine fails closed** on NaN/±inf/zero/negative inputs and on missing liquidity in live-eligible modes; portfolio VaR/ES and volatility targeting added (`risk.portfolio`).
- **Production startup**: Dockerfile uses bun + frozen lockfile, no `--accept-data-loss`, no masked failures, non-root, production server; production refuses to start without a persistent `AUTH_SESSION_SECRET`.
- **Tests**: 231 Python (+150 new this cycle), 82 market-data, 32 office, 22 ledger; strict factor suite warning-clean; `tsc` clean; build green with TS errors unmasked.
- Evidence: `reports/FINAL_REMEDIATION_REPORT.md`, `reports/FINAL_TEST_RESULTS.md`, `reports/PRODUCTION_READINESS_CHECKLIST.md`.
