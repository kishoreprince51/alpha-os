# Alpha OS Frontend Page Coverage

Inventory updated: 2026-12-24 (IST). The app has four URL page files. The
root route also hosts the Office SPA and a separate Workstation view switcher.
The map below distinguishes page existence from verification; it does not
claim every component has been visually tested.

## URL routes

| Route | Entry/component | Backend/data source | Current coverage |
|---|---|---|---|
| `/` | `src/app/page.tsx` → `OfficeApp` | `/api/office/state`, `/api/office/stream`, `/api/office/agent/[id]`, `/api/committee/[id]`, `/api/noticeboard`, `/api/telegram`, `/api/ceo/*`, plus integrated Market Lab/Capital calls | Implemented; existing workstation-integration browser evidence is documented, but no fresh whole-route visual pass in this task |
| `/login` | `src/app/login/page.tsx` → `LoginForm` | Server-side owner count; `/api/auth/setup`, `/api/auth/login`; Settings uses existing password/recovery routes | Sign-in/setup form present; OTP recovery flow not end-to-end verified |
| `/market-lab` | `src/app/market-lab/page.tsx` → `MarketLab` | `/api/market-lab/overview`, `/api/market-lab/symbol`, `/api/strategies`, `/api/paper/portfolio`, `/api/risk`, `/api/fno` | Implemented; route and data freshness have not received a fresh browser pass here |
| `/capital` | `src/app/capital/page.tsx` → `CapitalManagement` | `/api/capital`, `/api/capital/allocate`, `/api/capital/lock`, `/api/capital/live`, `/api/capital/check`, `/api/capital/reconcile` | Implemented; fresh interaction/browser verification not performed here |

## Office shell surfaces

| Surface | Components/data | Notes |
|---|---|---|
| The Office | `OfficeScene`, `ConversationRail`, `OfficeLegend`; `/api/office/state` with `/api/office/stream` and polling fallback | Actual agent, meeting, activity and scheduler state |
| Market Lab | `MarketLab` | Uses current Market Lab data APIs; symbol and market data are not fabricated by this UI |
| Capital | `CapitalManagement` | Calls existing capital ledger and control endpoints |
| Live Activity | `ActivityFeed`, `MeetingTranscript`; `/api/office/state`, `/api/committee/[id]` | Actual activity and meeting records |
| Noticeboard | `NoticeboardView`; `/api/noticeboard` | Persisted company notices |
| Telegram | `TelegramView`; `/api/telegram` | Existing integration state/actions |
| Settings | `Settings`; `/api/settings`, `/api/providers`, `/api/auth/recovery/settings` | Includes provider/settings actions and existing recovery settings; recovery delivery remains unverified |
| Department rooms | `DepartmentRoom`, `DepartmentsDirectory` | In-memory room/view mapping; mapped workstation component/API shown below |
| CEO chat | `CeoChat`; `/api/ceo/chat` | Persisted conversation and server response |
| Employee panel | `EmployeePanel`; `/api/office/agent/[id]` | Actual employee details/state |

## Workstation navigation and data sources

All keys below are mapped by `src/components/alpha/alpha-app.tsx`. Their
corresponding panels are imported from the listed components; grouped APIs
reflect direct fetches found in those components.

| Navigation group | Views/components | Data source/API examples |
|---|---|---|
| Company | Boss Dashboard (`BossDashboard`), Companions (`CompanionCenter`), Pipeline Center (`PipelineCenter`), Suggestions Center (`SuggestionsCenter`), PIA Dashboard (`PiaCenter`), Decision Intelligence (`DecisionCenter`), Knowledge Center (`KnowledgeCenter`), Skill Center (`SkillCenter`), Discovery Center (`DiscoveryCenter`), Overview (`Overview`), Department HQ (`DepartmentHQ`), CEO ↔ Managers (`ManagerComms`), Decision Ledger (`DecisionLedgerView`) | `/api/boss/*`, `/api/companions/*`, `/api/pipeline/*`, `/api/suggestions/*`, `/api/pia/*`, `/api/decision/*`, `/api/knowledge/*`, `/api/skills/*`, `/api/discovery`, `/api/health`, `/api/regime`, `/api/paper/portfolio`, `/api/recommendations`, `/api/committee`, `/api/departments`, `/api/ceo/messages`, `/api/ledger` |
| Chief Trading | Chief Trading (`ChiefTrading`) | `/api/chief/decision` and existing decision/committee services |
| Investment Office | Owner Financials (`InvFinance`), Assignments (`InvAssignments`), Day-End Reports (`InvReports`) | `/api/office/finance`, `/api/office/assignments`, `/api/office/reports`, `/api/office/knowledge` |
| Research | Market Lab (`MarketLab`), Market Monitor (`MarketMonitor`), Stock Scanner (`Scanner`), Intraday Desk (`IntradayDesk`), AI Committee (`Committee`), Recommendations (`Recommendations`), F&O Research (`FnoResearch`, roadmap badge), Event Calendar (`EventCalendar`) | `/api/market-lab/*`, `/api/market/monitor`, `/api/market/timeframes`, `/api/scan`, `/api/trades`, `/api/committee/*`, `/api/recommendations/*`, `/api/fno*`, `/api/events` |
| Skills & AI | Skills Centre, Training Centre, Repository & Skills Sync, GitHub Intelligence, Model Performance | `/api/skills/*`, `/api/learning/*`, `/api/sync`, GitHub integration, `/api/models` |
| Execution | Capital Management, Daily Budget, Senior Trader Desk, Paper Trading, Risk Management, Approval Centre | `/api/capital/*`, `/api/budget`, `/api/decision/*`, `/api/trades`, `/api/risk/*`, `/api/fno/analyze`, `/api/paper/*`, `/api/approvals` |
| Learning | Learning Intelligence (`LearningIntelligence`) | `/api/learning`, `/api/learning/experiences`, `/api/learning/lessons` |
| Intelligence | Agent Leaderboard, Regime Monitor, Backtest Lab (roadmap badge), Tournament (roadmap badge) | `/api/leaderboard`, `/api/regime`, `/api/backtest`, `/api/strategies`; roadmap badges are retained |
| Market Data Engineering | MDE Overview, Provider Centre, Live Monitor, F&O Monitor, Data Quality, Historical Data, API & Connections, Agent Activity | `/api/market-data/overview`, `/sources`, `/quotes`, `/fno`, `/quality`, `/history`, `/connections`, `/activity` |
| System | Data Providers, Compliance & Audit, Settings | `/api/providers`, `/api/audit`, `/api/events`, `/api/settings`, `/api/auth/recovery/settings` |

## Controls added in this task

| Control | Action | Data source |
|---|---|---|
| Desktop collapse/expand | Changes Workstation sidebar width and stores preference | `localStorage` key `alpha-sidebar-collapsed` |
| Command palette | `Ctrl/⌘+K`; filters current Workstation view navigation | Existing in-memory `NAV` entries |
| Instrument search | Debounced server query; selecting an instrument opens its Market Lab symbol detail | Owner-authorized `/api/instruments?q=...` and existing `/api/market-lab/symbol` |

## Not yet covered

- Each nested workstation panel still needs an interaction inventory and
  breakpoint-specific browser test.
- API mapping above is a source inventory, not evidence that every endpoint
  was exercised in this task.
- Deep-linkable URL state for the 52 workstation views is not implemented.
- Backtest Lab and Tournament remain roadmap/scaffold views; no functionality
  is claimed beyond the existing implementation.
- No market-data provider, strategy return, P&L, agent progress, or chart value
  was added as hardcoded demonstration data.
