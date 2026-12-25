# Alpha OS — Product Baseline

**Date:** 2026-12-25  
**Commit:** e003c21f58473de5dd06efcad6230ec4d0003ecf  
**Branch:** feature/alpha-os-futuristic-frontend

## 1. Repository Summary

| Property | Value |
|---|---|
| Framework | Next.js 16.5 (React 19), TypeScript, Tailwind/shadcn |
| Database | Prisma + SQLite (WAL mode, 15s busy_timeout) |
| Python engine | Python 3.11, numpy 2.4.6, pandas 3.1.2, scikit-learn 1.9.1 |
| Runtime | Bun 1.4.4 |
| API routes | 199 route handlers in `src/app/api/` |
| Engine tests | 616 passed (venv Python) |
| JS dependencies | 514 packages, 0 vulnerabilities (bun audit) |
| Python dependencies | 10 project deps, 0 vulnerabilities (pip-audit) |

## 2. Module Inventory

| Module | Frontend | Backend | DB Integration | Real Workflow Verified | Status |
|---|---|---|---|---|---|
| Authentication / Login | ✅ | ✅ | ✅ | ✅ | Fully functional |
| Owner Setup | ✅ | ✅ | ✅ | ✅ | Fully functional |
| Password Recovery | ✅ | ✅ | ✅ | ⚠️ | Email/Telegram optional (unconfigured in test) |
| Boss Command Center | ✅ | ✅ | ✅ | ✅ | Fully functional |
| Owner Financials | ✅ | ✅ | ✅ | ✅ | Fully functional |
| Capital Management | ✅ | ✅ | ✅ | ✅ | Fully functional |
| Risk Configuration | ✅ | ✅ | ✅ | ✅ | Fully functional |
| Paper Trading | ✅ | ✅ | ✅ | ✅ | Fully functional |
| Trade History / Ledger | ✅ | ✅ | ✅ | ✅ | Fully functional |
| Portfolio / Positions | ✅ | ✅ | ✅ | ✅ | Fully functional |
| Stock Scanner | ✅ | ✅ | ✅ | ✅ | Fully functional |
| F&O Intelligence | ✅ | ✅ | ✅ | ✅ | Fully functional |
| Quant Backtesting | ✅ | ✅ | ✅ | ✅ | Fully functional |
| Market Monitor | ✅ | ✅ | ✅ | ✅ | Fully functional |
| Market Data (quotes) | ✅ | ✅ | ✅ | ✅ | Fully functional (MOCK + YAHOO) |
| Agent Registry | ✅ | ✅ | ✅ | ✅ | Fully functional |
| Agent Task Delegation | ✅ | ✅ | ✅ | ✅ | Fully functional |
| Agent Tool Permissions | ✅ | ✅ | ✅ | ✅ | Fully functional |
| Investment Office | ✅ | ✅ | ✅ | ⚠️ | LLM-dependent (ZAI not configured) |
| CEO Chat | ✅ | ✅ | ✅ | ⚠️ | LLM-dependent (ZAI not configured) |
| Research Committee | ✅ | ✅ | ✅ | ⚠️ | LLM-dependent |
| Red Team | ✅ | ✅ | ✅ | ✅ | Fully functional (rule-based) |
| Pipeline Center | ✅ | ✅ | ✅ | ✅ | Fully functional |
| Knowledge / Documents | ✅ | ✅ | ✅ | ✅ | Fully functional (FTS5) |
| Settings / Account Security | ✅ | ✅ | ✅ | ✅ | Fully functional |
| Infrastructure Health | ✅ | ✅ | ✅ | ✅ | Fully functional |
| Telegram Integration | ✅ | ✅ | ✅ | ⚠️ | Optional (bot token not configured) |
| Scheduler / Workers | ✅ | ✅ | ✅ | ✅ | Fully functional (in-process) |
| Backup / Restore | ✅ | ✅ | ✅ | ✅ | Fully functional (scripts) |

## 3. Architecture

- **Frontend**: Next.js 16.5 App Router, React 19, Tailwind CSS, shadcn/ui
- **Backend**: 199 API route handlers in `src/app/api/`
- **Database**: SQLite via Prisma, WAL journal, 15s busy_timeout, FTS5 search
- **Python engine**: 65+ CLI commands (backtest, F&O, indicators, risk, quant, etc.)
- **Authentication**: Custom owner-auth (scrypt, HMAC session cookies, rate limiting)
- **Security**: Edge proxy + ownerGuard() double-check, CSRF defence, dev bypass loopback-only
- **Trading**: Paper trading default, live trading disabled, capital limits enforced
- **AI agents**: 17 agents, 14 tool categories, per-agent allowlists
- **Scheduler**: In-process (scanner, learning, skills, office autonomy)

## 4. External Dependencies

| Dependency | Status | Notes |
|---|---|---|
| LLM (ZAI/NVIDIA/Ollama) | NOT CONFIGURED | App runs in degraded mode; CEO/office features limited |
| Telegram bot | NOT CONFIGURED | Optional; poller running but no token |
| SMTP email | NOT CONFIGURED | Optional; recovery unavailable without it |
| Market data (Kite/Angel/Upstox) | DISABLED | Paper trading uses MOCK + YAHOO (free) |
| Broker integration | NOT CONFIGURED | Live trading disabled by design |

## 5. Known Limitations

1. LLM features (CEO chat, Investment Office, Research Committee) require ZAI/NVIDIA/Ollama configuration
2. Telegram integration requires bot token
3. Email recovery requires SMTP configuration
4. Single-instance only (no distributed locking)
5. No CSP configured (low priority)
6. No MFA implemented (medium priority for future)
7. Engine tests require venv Python (system Python lacks pandas)