# Alpha OS — Owner Acceptance and Handover

**Date:** 2026-12-25  
**Commit:** e003c21

## 1. How to Start

```bash
cd "D:/ai_agent_email/PROJECT_ALPHA_SENIOR_TRADER_UPGRADE 2"
bun run dev
```

Wait for "Ready" message. Open http://localhost:3000 in browser.

## 2. How to Access

- Navigate to http://localhost:3000
- Login with owner credentials
- Dashboard loads at `/` (Boss Command Center)

## 3. Verify Account and Capital

- Go to Settings → verify owner profile
- Go to Capital → verify ₹1,000,000 limit
- Go to Risk → verify risk configuration

## 4. Inspect Infrastructure Health

- Navigate to `/health` or call `/api/health`
- Verify 7/12 components operational
- Database: UP, integrity OK
- Engine: UP (Python 3.11.9)

## 5. Verify Market-Data Classification

- All data labeled: LIVE_AUTHORIZED, DELAYED, HISTORICAL, SIMULATED, UNKNOWN
- MOCK provider = SIMULATED
- YAHOO provider = UNOFFICIAL (delayed)
- Live providers = DISABLED

## 6. Run Safe Research Workflow

- Navigate to Scanner → run a scan
- Navigate to F&O → analyze option chain
- Navigate to Backtest → run a backtest
- Results are SIMULATED (no real market data)

## 7. Execute Controlled Paper Trade

- Navigate to Paper Trading → create paper order
- Verify order appears in trade ledger
- Verify position updates in portfolio
- Verify P&L calculation

## 8. Review Trade Ledger

- Navigate to Trades → view all paper trades
- Verify charges, P&L, timestamps
- Export if needed

## 9. Inspect Agent Activity

- Navigate to Office → view agent registry
- Navigate to Tasks → view task history
- Verify agent tool permissions

## 10. Verify Backup Status

```bash
bun run db:snapshot
```

Backup created in `db/backups/` with integrity verification.

## 11. Perform Safe Restore Test

```bash
bun run db:restore --from db/backups/<backup>.db
```

Restore verifies integrity before overwriting. Original backed up as `.pre-restore`.

## 12. Review Critical Logs

- Check `server.log` for application logs
- Check console output for scheduler/worker status
- Check `/api/health` for component status

## 13. Shut Down Safely

- Press Ctrl+C in terminal
- Database WAL checkpointed automatically
- No data loss on graceful shutdown

## 14. Update Application

```bash
git pull origin feature/alpha-os-futuristic-frontend
bun install
bun run db:migrate
bun run build
```

## 15. Recover from Critical Service Failure

- Database: restore from backup (`bun run db:restore`)
- Engine: restart dev server (engine spawns per call)
- Scheduler: restart dev server (in-process)
- Auth: verify AUTH_SESSION_SECRET in .env
- LLM: configure ZAI_API_KEY or Ollama URL in .env

## Safety Notes

- LIVE_TRADING_ENABLED=false — do not change
- ENABLE_LIVE_ORDER_EXECUTION=false — do not change
- No real broker credentials configured
- All trading is paper/simulated
- .env contains secrets — never commit