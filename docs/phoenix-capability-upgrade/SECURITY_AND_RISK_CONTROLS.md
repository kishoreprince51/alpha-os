# Security and Risk Controls

## 1. Preserved guardrails

- **Paper-trading only.** No new execution, order-placement, broker or live-trading pathway was added. The risk gateway (`engine/alpha/risk.py`), capital constitution, virtual capital ceiling (including the ₹1,000 per-user cap where configured), and the existing live-trading lock remain untouched.
- **No AI override.** New endpoints produce research artifacts (scans, signals, reports, F&O analysis). None of them calls the paper order service, approval service or risk gateway, and none can flip live trading on. AI agents consuming notices cannot bypass the deterministic risk gateway because the gateway path is unchanged and requires existing approval/risk flows.
- **No automatic strategy promotion.** A backtest verdict is a research label; promotion stages (`RESEARCH → BACKTEST → VALIDATION → OUT-OF-SAMPLE TEST → PAPER TRADING → RISK APPROVAL → AUTHORIZATION`) remain governed by the existing validation/approval controls. The Backtest Lab UI explicitly states this.
- **No silent order execution / no stale-data execution.** No execution path exists in the new code.

## 2. Authentication and authorization

- Every new route (`/api/scan/definitions`, `/api/scan/run`, `/api/market-intelligence`) calls `ownerGuard()` as its first step and returns the 401/403 response when denied, matching existing routes. The extended `GET /api/fno` retains `ownerGuard()`.
- `AUTH_DEV_BYPASS=1` bypass (existing) only activates outside production and only for loopback requests per the proxy; it is off by default.

## 3. Input validation and resource limits

| Surface | Control |
|---|---|
| Rule grammar | Whitelisted types (`INDICATOR`, `PRICE`, `VOLUME`, `RELATIVE_STRENGTH`, `TIMEFRAME`), operators, timeframes, price fields, MACD/BB/SUPERTREND fields; nesting depth ≤ 5; total conditions ≤ 60; ruleset must be non-empty; non-finite thresholds rejected (`BAD_RULESET`) |
| Scanner universe | `limit` clamped 1..400, `top_n` clamped 1..500, symbols list capped at 400; only active EQ instruments |
| Definitions API | `name` trimmed to 80 chars, description to 400; action whitelist; `scheduleEveryMin` clamped 5..1440; `newVersion`/`clone`/`save` re-validate ruleset; delete/nonexistent → 404 |
| Market reports | `kind` whitelist (`REPORT_KINDS`); `body`/`dataJson` lengths bounded before persistence; noticeboard excerpt capped 12,000 chars |
| F&O expiry | Must match an expiry present in the chain, else `404 NO_EXPIRY` listing valid values |
| Engine calls | Existing `runEngine` timeouts (scan 180 s, market intel 120 s, F&O 30–60 s); payloads built server-side from DB bars |
| Persistence caps | `resultsJson` ≤ 900 KB, `evidenceJson` ≤ 20 KB, report `dataJson` ≤ 50 KB |

No raw SQL is introduced; all DB access goes through Prisma or the existing non-destructive migration script.

## 4. Data integrity and labeling safeguards

- Simulated chains never carry a live label: `/api/fno` returns `label: "SIMULATED"`, `dataSourceClass: "SIMULATED"`; UI shows a SIMULATED badge and warning notice.
- Market intelligence institutional activity is hard-coded unavailable with reason/source NONE; no placeholder numbers.
- Engine reports missing data as `available: false` / `UNKNOWN` / `UNAVAILABLE` rather than zeros; scanner evaluates with missing history → skipped, not guessed.
- No secrets are added to client code; new components call server APIs only. No API keys are required by the new modules.

## 5. Telegram notification safety

- Alerts are sent only when explicitly requested (`notify` checkbox) or for scheduled definitions, and only when at least one new (non-duplicate) signal exists.
- Message content contains only scan name, counts, symbol and numeric score — no secrets, no positions, no account data.
- When Telegram is unconfigured `sendTelegram` is a no-op; API reports `NOT_CONFIGURED`/`NOT_SENT`; failures are swallowed after primary persistence.

## 6. Database migration safety

- `bun run db:migrate` took a backup, applied 35 statements (3 CREATE TABLE + indexes), preserved all 34 guarded table counts and FTS tables, and reported `integrity_check: ok`, `foreign_key_check: clean`. No data was dropped or modified in existing tables.
- New tables are additive; `ScanSignal.signalKey` has a UNIQUE index enforcing duplicate suppression at DB level. A race on insert is caught and counted as suppressed.

## 7. Audit trail

New audited actions: `SCAN_DEFINITION_SAVED`, `SCAN_DEFINITION_CLONED`, `SCAN_DEFINITION_VERSIONED`, `SCAN_DEFINITION_SCHEDULE`, `SCAN_DEFINITION_DELETED`, `SCAN_RULE_RUN`, `MARKET_REPORT_GENERATED`, plus existing `FNO_ANALYZED` and `BACKTEST_RUN` triggered by the new UI.

## 8. Findings / residual risks

- **Scheduler in-process:** scheduled scans run inside the Next.js server process; if the server is down, scheduled scans do not run (they run on next server start when due). Acceptable for a single-user research app; no external job runner is added.
- **Mock F&O data:** all option analytics are research simulations, not tradeable quotes; misuse risk is mitigated by labels and notices but remains an operational/behavioral control, not a technical one.
- **Telegram alert content:** symbol/score is research output; no action buttons or order links are included.
- **No CSRF token added:** routes rely on the existing same-origin cookie session model used by all other routes; no change to auth design.
- **Unrelated pre-existing working-tree changes:** not staged or altered by this change (see `IMPLEMENTATION_STATUS.md`). No new security issue was observed in the files touched, but a full-repository security audit was out of scope.
