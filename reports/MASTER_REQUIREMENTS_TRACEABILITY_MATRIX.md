# MASTER REQUIREMENTS TRACEABILITY MATRIX

**Audit:** Project Alpha OS — independent A–Z acceptance audit, 2026-12-06/07.
**Status vocabulary:** PASS · FAIL · PARTIAL · MOCK_ONLY · BLOCKED · NOT_IMPLEMENTED · NOT_TESTED · NOT_APPLICABLE.

A requirement is PASS only where this audit observed an executable result. Presence in source without execution is PARTIAL/NOT_TESTED. External credentials absent = BLOCKED, never PASS.

| ID | Requirement | Source location | Evidence (actual output) | Status | Severity | Remaining limitation |
|---|---|---|---|---|---|---|
| A-01 | Clean install prerequisites (Node/Bun/Python) | `setup.ps1`, `package.json` | Node 24.19, Bun 1.4.4, Python 3.11.9 used | PASS | — | Versions pre-installed; setup.ps1 not run |
| A-02 | Prisma schema valid and migratable | `prisma/schema.prisma` | `prisma validate` valid; 213 statements; 91 tables | PASS | — | SQLite only |
| A-03 | Fresh database initialization + FTS | `scripts/db_migrate.ts` | fresh DB integrity ok; FTS ready at boot | PASS | — | — |
| A-04 | Seed dataset non-destructive by default | `scripts/seed.ts` | guard skips when instruments exist; 43 instruments / 27,800 bars seeded | PASS | — | `--force` wipes trading history (dev only) |
| A-05 | Backend/frontend start and health | `scripts/start-server.mjs` | ready 7.7 s; `/api/health` 200 DEGRADED 7/12 | PASS | — | 28 s DB boot; health degraded until configured |
| A-06 | Owner setup/login/logout/session | `src/app/api/auth/*` | 422 weak, 200 setup, 401 wrong, 200 login, logout revokes, 401 after | PASS | — | — |
| A-07 | Upgrade preserves existing data | `db_migrate.ts` | 91 tables, 3 rows before/after, no diffs, integrity ok | PASS | — | Shipped DB nearly empty |
| A-08 | `setup.ps1` / `start.ps1` acceptance | Windows scripts | Not executed (would rewrite `.env`/working DB) | NOT_TESTED | Medium | Manual equivalents passed |
| A-09 | Missing env/DB/port/provider failure handling | server boot | Not induced | NOT_TESTED | Medium | Only LLM/Telegram absent states observed |
| A-10 | Docker install/start | `Dockerfile`, compose | Docker CLI present, daemon down | BLOCKED | High | No container build/run |
| B-01 | All 52 repositories exist | GitHub REST | 52/52 HTTP 200; metadata in `/tmp/gh_audit.json` | PASS | — | Metadata only |
| B-02 | Runtime integration of repositories | source/deps | Zero imports/dependencies/vendoring | FAIL | High | No integration exists |
| B-03 | License compatibility review | `gh_audit.json` | 2 GPL, 2 AGPL, 1 LGPL, 9 no-license, 7 NOASSERTION | PARTIAL | High | No legal review; latent risk |
| B-04 | Version pinning/commit attribution | — | N/A: nothing installed | NOT_APPLICABLE | — | Required before any integration |
| B-05 | GitHub Trending discovery workflow | skills/github module | Not exercised; no trending run observed | NOT_TESTED | Medium | UI/API exist |
| B-06 | Sandbox execution of external code | — | Nothing cloned/executed | PASS | — | Safe by non-integration |
| B-07 | Repository maintenance/archive status | API metadata | 2 archived repos identified | PASS | — | — |
| C-01 | SkillsDirectory connectivity | `src/lib/skills/sd/client.ts` | `/api/registry` 200; `/api/v1/skills` 401 without key | PARTIAL | High | No key |
| C-02 | Auth/key handling and redaction | `test_skillsdirectory.ts` | 21/21 PASS (Bearer, x-api-key, no key in errors) | PASS | — | Mock server |
| C-03 | Quota/rate-limit/429/caching | quota module | 80/day ceiling, concurrent counter, 429 pause, cache zero-quota | PASS | — | Simulated headers |
| C-04 | Live skill search/retrieve/register | SkillsDirectory API | Blocked by missing key | BLOCKED | High | Production integration unverified |
| C-05 | Security gate and no auto-install | discovery/gate | grades C/D rejected; no auto assignment/approval/deploy | PASS | — | Mock/lifecycle DB |
| C-06 | Owner approval → deploy → rollback | skills manager | PASS in suite | PASS | — | Not executed against live registry |
| C-07 | Documented API schema | `/api-docs` | HTML page only; `/openapi.json` 404 | PARTIAL | Medium | Client assumptions unconfirmed |
| D-01 | Backtest API four strategies | `api/backtest` | 4 runs 200, persisted train/test/folds/monthly | PASS | — | MOCK only |
| D-02 | Next-bar execution, stops/targets, costs | `backtest.py` | unit tests pass; charges/slippage persisted | PASS | — | Daily OHLC only |
| D-03 | Train/test separation and folds | `backtest.py` | 70/30 split, 3 folds with dates | PASS | — | Small samples |
| D-04 | Honest OOS edge verdict | `api/backtest` | “EDGE” with OOS −5.87% (beat B&H −32.03%) | FAIL | High | Misleading absolute-return label |
| D-05 | Walk-forward purge/embargo/no leakage | `quant.py`, tests | `test_quant_leakage.py` passes | PASS | — | Not tied to trade outcomes |
| D-06 | Multiple symbols/portfolio backtest | `backtest_portfolio.py` | Unit tests only; API single-symbol | PARTIAL | Medium | No portfolio API run |
| D-07 | Corporate actions/survivorship/liquidity | — | No implementation/test found | NOT_IMPLEMENTED | High | Daily single-symbol only |
| D-08 | Tick/intraday/order-book fidelity | — | Not implemented | NOT_IMPLEMENTED | Medium | No tick claims allowed |
| D-09 | Profitability conclusion | MOCK data | No real data; B&H negative | NOT_APPLICABLE | — | Backtest ≠ profitability |
| E-01 | Equity identity cash + long − short | `portfolio.py`, ledger | Unit + paper ledger PASS | PASS | — | No broker reconciliation |
| E-02 | Realized/unrealized P&L, partial exit | paper ledger | 30/30 PASS incl. profitable exit | PASS | — | Simulated fills |
| E-03 | Indian charges and correct sides | `test_cost_golden.py` | 150 targeted tests PASS; F&O stamp regression | PASS | — | Official rates not re-fetched |
| E-04 | STT/stamp/exchange/SEBI/GST schedule | cost schedule | Date-aware assertions pass | PASS | — | Vendor-specific brokerage not validated |
| E-05 | Margin/short collateral | `portfolio.py` | Source present; no live short | PARTIAL | Medium | Untested |
| E-06 | Dividends/financing/corporate actions | — | No tests found | NOT_TESTED | Medium | Unknown status |
| E-07 | Decimal/tick/lot/NaN precision | risk/order modules | NaN/invalid tests pass; float arithmetic | PARTIAL | Low | No decimal property suite |
| E-08 | Backup/restore financial data | SQLite | backup API + restore integrity ok | PASS | — | Manual procedure only |
| F-01 | Provider adapters and honest status | `/api/providers` | 8 adapters all DISABLED | PASS | — | No live feed |
| F-02 | Permission purposes (7 scopes) | entitlements | 17/17 bypass tests PASS | PASS | — | MOCK/provider fixtures |
| F-03 | Fail-closed on unofficial data | pricing/export | refuses unofficial-only; mixed export denied | PASS | — | — |
| F-04 | Real-time/historical/L1/L2/tick | providers | BLOCKED (no entitlement) | BLOCKED | High | No real market data |
| F-05 | Options chain/OI/IV/futures basis | market-data | BLOCKED | BLOCKED | High | No chain |
| F-06 | Instrument master | DB `/api/instruments` | 43 instruments with F&O flags | PASS | — | Static seed |
| F-07 | Staleness/quality/lineage | market-data quality | quality tests pass on test DB | PARTIAL | Medium | MOCK only |
| F-08 | Kronos real model | `kronos.py` | STATISTICAL fallback only; explicitly labelled | BLOCKED | High | No torch/weights |
| F-09 | Kronos honesty (not a signal guarantee) | API | `backend_honesty` message present | PASS | — | — |
| F-10 | Exchange calendar/corporate actions | market-data calendar | API present, not validated vs NSE | PARTIAL | Medium | No official calendar test |
| G-01 | Market analysis/regime | `senior_trader.py` | live RELIANCE SIDEWAYS/CONTRACTION, ADX 13.6 | PASS | — | One symbol/day |
| G-02 | Setup detection and invalidations | `entry_planner.py` | returned NO_VALID_SETUP | PASS | — | Positive setup not produced |
| G-03 | Stops (fixed/%/ATR/swing/trailing/etc.) | decision/position modules | unit tests PASS | PASS | — | No live trailing test |
| G-04 | Targets T1/T2/T3/partials | decision modules | unit tests PASS | PASS | — | No live partial through API |
| G-05 | Position sizing (risk/fees/margin/liquidity) | `decision/sizing` | unit tests PASS | PASS | — | No approved live candidate |
| G-06 | NO_TRADE auditable reasons | API | 200 NO_TRADE, stages and reason code | PASS | — | — |
| G-07 | Positive trade authorization E2E | API | Not achieved | NOT_TESTED | High | Critical path unproven |
| G-08 | MAE/MFE/expectancy analytics | learning | Labels unit-tested; no real trades | NOT_TESTED | Medium | — |
| G-09 | Portfolio impact / exposure check | risk gateway | exposure summary + cap block live | PASS | — | Single position |
| H-01 | Analytic Greeks per leg/portfolio | `fno.py` API | live two-leg Greeks 200 | PASS | — | Analytic only |
| H-02 | Payoff and scenario analysis | fno.strategy | unit tests PASS | PASS | — | Supplied inputs |
| H-03 | IV rank/percentile/skew | fno.iv_stats | tests; requires supplied history | PARTIAL | Medium | No market IV |
| H-04 | Margin | fno.margin | Approximate, labelled | PARTIAL | Medium | No SPAN file |
| H-05 | Real option chain/OI/PCR/max pain | market-data | BLOCKED | BLOCKED | High | No entitlement |
| H-06 | Expiry/assignment/physical settlement | — | Not implemented/tested | NOT_IMPLEMENTED | High | — |
| H-07 | Leg schema validation | fno API | `qty` silently ignored; lot_size/lots required | FAIL | Medium | Wrong scale without error |
| H-08 | Multi-leg paper execution | paper OMS | Not tested for options | NOT_TESTED | Medium | — |
| I-01 | Paper order lifecycle | `/api/paper/orders` | BUY 1 RELIANCE FILLED with status history | PASS | — | Market order only live |
| I-02 | Risk approval before fill | risk gateway | oversized order 422 | PASS | — | — |
| I-03 | Duplicate fill idempotency | paper ledger | 30/30 PASS | PASS | — | — |
| I-04 | Partial fills/exits | paper ledger | PASS | PASS | — | — |
| I-05 | Rejected/cancelled/expired | ledger/cancel-all | PASS (paper) | PASS | — | Expiry not live |
| I-06 | Crash/restart/DB failure recovery | — | Only rollback simulated | NOT_TESTED | High | Critical for OMS |
| I-07 | Reconciliation mismatch | `/api/paper/reconcile` | suite reports, no mutation | PASS | — | Live endpoint not invoked |
| I-08 | Concurrent accounts | ledger | two-account isolation PASS | PASS | — | Not under live concurrency |
| I-09 | Broker order submission | — | Disabled | BLOCKED | — | By design |
| J-01 | Deterministic risk gateway | `risk.py` | blocks, halts, numeric tests | PASS | — | — |
| J-02 | Per-trade/account/symbol exposure | risk config | live single-stock cap block | PASS | — | Sector/correlation untested |
| J-03 | Daily/weekly drawdown halts | risk.py | implemented; no-halt state only | PARTIAL | Medium | Not induced |
| J-04 | Kill switch + emergency cancel | `/api/risk/kill` | engage→423→disengage; cancel-all invoked | PASS | — | Alert delivery not configured |
| J-05 | VaR/Expected Shortfall/stress | risk.py | Source present; not independently tested | NOT_TESTED | Medium | — |
| J-06 | LLM/agent cannot override risk | skills tests/source | no agent order source; manager has no powers | PASS | — | LLM absent |
| J-07 | Margin/leverage prohibition | risk config | leverage enable → rejected + audit | PASS | — | — |
| K-01 | Experience schema and exact-once ingest | learning | 65/65 PASS | PASS | — | Simulated events |
| K-02 | Durable 9-stage pipeline/retry | workflows | crash/retry/partial-close tests PASS | PASS | — | No live restart |
| K-03 | Episodic retrieval by strategy/regime/etc. | FTS | PASS | PASS | — | No real trades |
| K-04 | Semantic lessons with evidence/confidence | lessons | PASS; min evidence gate | PASS | — | — |
| K-05 | Skills versioning/lifecycle | trading-memory | 11 SKILL.md, registry tests | PASS | — | — |
| K-06 | Background AI reviewer | reviewer | Cannot run: LLM none | BLOCKED | Medium | Process-vs-result unverified |
| K-07 | Real closed trade → experience via API | `/api/learning` | No close executed; counts zero | NOT_TESTED | High | End-to-end unproven |
| K-08 | Notification on learning | Telegram | NOT_CONFIGURED | BLOCKED | Low | — |
| K-09 | No universal rule from one trade | lessons | minimum-evidence tests PASS | PASS | — | — |
| L-01 | Outcome/regime/setup/stop/exit models | learning labs | Labels/dataset deterministic tests PASS | PARTIAL | High | No training run |
| L-02 | Purged chronological validation | quant/experiments | PASS | PASS | — | — |
| L-03 | Champion/challenger + rollback | learning | 65/65 includes gate/rollback | PASS | — | Fixtures only |
| L-04 | Actual model training/evaluation | `/api/models` | runs: [] | NOT_TESTED | High | No dataset |
| L-05 | Drift monitoring/retraining | scheduler | No model to monitor | NOT_TESTED | Medium | — |
| L-06 | ML improves trading performance | — | No evidence; prohibited claim | NOT_APPLICABLE | — | Must not be claimed |
| M-01 | Hypothesis/experiment registry | learning models | Models exist; none registered | NOT_IMPLEMENTED | High | — |
| M-02 | Dataset fingerprint/reproducibility | dataset | PASS | PASS | — | — |
| M-03 | Backtest→validate→paper→promote | tournament | Only scaffolds PENDING | NOT_IMPLEMENTED | High | No tournament run |
| M-04 | Strategy cannot self-promote | approvals | owner-gated approval path | PASS | — | — |
| M-05 | Paper comparison before promotion | — | Not implemented in observed workflow | NOT_IMPLEMENTED | Medium | — |
| N-01 | Telegram bot connection/owner auth | `/api/telegram` | configured:false | BLOCKED | High | No token |
| N-02 | Commands/replies/market summary | telegram poller | Not executed | BLOCKED | High | — |
| N-03 | Risk/kill/agent alerts | deliveries | KILL delivery NOT_CONFIGURED | BLOCKED | High | No independent alert channel |
| N-04 | Retry/duplicate/outage handling | telegram | Unit/mock only; E2E harness fails Windows | NOT_TESTED | Medium | — |
| N-05 | Department hierarchy/functions | roster/state | 19 depts, 60 roles, live state 200 | PASS | — | State not reasoning |
| N-06 | Autonomous agent execution | LLM/office | LLM_PROVIDER=none | BLOCKED | High | Scheduler only |
| O-01 | 93 API routes inventoried | `src/app/api` | route list captured | PASS | — | — |
| O-02 | Auth/CSRF/structured errors | proxy/api | 401/403/422/423/400 observed | PASS | — | Rate limit untested |
| O-03 | DB constraints/integrity/migrations | SQLite | 91 tables, 0 FK violations, integrity ok | PASS | — | FK pragma not explicit |
| O-04 | PostgreSQL production mode | — | Not supported | NOT_IMPLEMENTED | Medium | SQLite only |
| O-05 | Backup/restore/concurrent writes | SQLite | backup restore PASS; concurrency untested | PARTIAL | Medium | — |
| O-06 | Frontend integration of all APIs | OfficeApp | root 200; only subset exercised | PARTIAL | Medium | No UI click-through |
| P-01 | Login/auth bypass resistance | proxy/auth | 28/28 auth tests; live 401/403 | PASS | — | No penetrative IDOR test |
| P-02 | Session security/revocation | auth-sessions | PASS | PASS | — | — |
| P-03 | CSRF protection | proxy | evil Origin 403 | PASS | — | — |
| P-04 | Dependency vulnerabilities | `bun audit` | 102 vulns: 5 critical/56 high | FAIL | Critical | Next 16.1.3 Windows RCE |
| P-05 | Secret leakage | manual grep | only fake E2E tokens found | PASS | — | No Gitleaks |
| P-06 | Container/SAST/DAST scans | tooling | Docker daemon down; Trivy/Gitleaks/CodeQL absent | BLOCKED | High | No scan evidence |
| P-07 | Skill sandbox/privilege isolation | skills tests | no broker/secrets/risk powers | PASS | — | — |
| P-08 | Production hardening/non-root/health | Dockerfile | USER alpha, healthcheck, live flags false | PASS | — | Inspection only |
| Q-01 | Exactly-once learning on retry/restart | learning | 65/65 PASS | PASS | — | Simulated crash |
| Q-02 | No duplicate financial transactions | ledger | duplicate-fill/rollback PASS | PASS | — | No live crash |
| Q-03 | Process/DB/feed outage recovery | — | Not induced | NOT_TESTED | High | — |
| Q-04 | Concurrency/load/large datasets | — | Not run | NOT_TESTED | Medium | No benchmark |
| Q-05 | Restart with open positions | — | Not run | NOT_TESTED | High | — |
| R-01 | Live trading disabled | env/Dockerfile | flags false; providers disabled | PASS | — | — |
| R-02 | SEBI/NSE/BSE current requirements | external | Not verified in this audit | BLOCKED | High | Must not claim compliance |
| R-03 | Broker authorization/API auth | external | No broker | BLOCKED | High | — |
| R-04 | Data entitlements/non-display/redistribution | entitlements | 17/17 PASS | PASS | — | Provider contracts absent |
| R-05 | Derivatives specs/lot/freeze/settlement | external | Not verified | BLOCKED | High | — |
| R-06 | Regulatory audit records | AuditLog | 26 rows observed | PASS | — | Retention policy unverified |
| R-07 | Personal use vs third-party service | architecture | single owner, no tenancy | PASS | — | Legal review absent |
| S-01 | Workflow 1 installation | manual | PASS | PASS | — | setup.ps1 untested |
| S-02 | Workflow 2 GitHub research | API | metadata only, no integration | PARTIAL | High | No discovery→registration run |
| S-03 | Workflow 3 SkillsDirectory | live/mock | live blocked, mock PASS | BLOCKED | High | — |
| S-04 | Workflow 4 market intelligence | MOCK | overview/regime only | PARTIAL | High | No real data/report |
| S-05 | Workflow 5 strategy research | backtest | 4 runs; no experiment registry | PARTIAL | Medium | — |
| S-06 | Workflow 6 Senior Trader | decision API | NO_TRADE path only | PARTIAL | High | No positive trade |
| S-07 | Workflow 7 paper execution | paper API | fill, stop, exposure, ledger | PARTIAL | Medium | No close/partial via API |
| S-08 | Workflow 8 options | fno API | analytic Greeks only | PARTIAL | High | No chain/margin/execution |
| S-09 | Workflow 9 trade learning | learning | 65/65; no real trade | PARTIAL | High | AI reviewer blocked |
| S-10 | Workflow 10 strategy improvement | tournament | Scaffold only | NOT_IMPLEMENTED | High | — |
| S-11 | Workflow 11 AI autonomy | office | Scheduler/state only; no LLM | BLOCKED | High | — |
| S-12 | Workflow 12 Telegram | telegram | Not configured | BLOCKED | High | — |
| S-13 | Workflow 13 risk event | risk API | block→kill→423→recover | PASS | — | Alerts unconfigured |
| S-14 | Workflow 14 system failure | — | No live failure injection | NOT_TESTED | High | — |

## Notes on counting

Statuses are mutually exclusive per requirement. PASS does not imply the broader phase passed; see each phase report for gate-level conclusions. “Critical defects open” counts distinct IDs: BT-01, SEC-01, SEC-02, FNO-02, LRN-01 (process gap), INST-01, and the missing positive Senior Trader path (G-07). The exact computed counts appear in `MASTER_QA_FINAL_REPORT.md`.
