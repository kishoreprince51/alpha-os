# Alpha OS — Information Architecture

Date: 2026-12-25 · Branch: feature/alpha-os-futuristic-frontend

## Single shell

`src/app/page.tsx` (owner-guarded) renders `AlphaShell` from
`src/components/alpha/shell.tsx`.

The shell provides:

- **Global header** — brand, workspace tab bar (`role="tab"`, 9 workspaces),
  engine/LLM/data status chips (from `/api/health`), IST clock, trading-mode
  badge (`PAPER · LIVE DISABLED`), kill-switch badge, command palette button,
  theme toggle.
- **Sidebar** — 9 workspaces with icons. The active workspace expands its
  sub-views (`aria-current`). Collapsible on desktop (persisted in
  `localStorage` key `alpha-sidebar-collapsed`); drawer on mobile.
- **Content area** — active view; keyboard skip link; breadcrumb
  (`workspace / view`).
- **Command palette** — `Ctrl/⌘+K`; searches all views and existing
  `/api/instruments?q=`; selecting an instrument opens the Trading Terminal on
  that symbol.
- **Deep-linkable state** — `#/workspace/view` in the URL hash via
  `history.replaceState`; reload and back/forward restore the view.

## Workspace → view → component → data source

| Workspace | View key | Label | Component | Primary APIs |
|---|---|---|---|---|
| Overview | `overview` | Overview | `Overview` | `/api/health`, `/api/regime`, `/api/paper/portfolio`, `/api/recommendations`, `/api/committee` |
| Trading Terminal | `terminal` | Trading Terminal | `TradingTerminal` (new) | `/api/market-lab/overview`, `/api/market-lab/symbol`, `/api/paper/orders`, `/api/paper/portfolio`, `/api/paper/estimate` (new), `/api/risk` |
| Trading Terminal | `paper` | Paper Trading | `PaperTrading` | `/api/paper/*` |
| Trading Terminal | `intraday` | Intraday Desk | `IntradayDesk` | existing intraday APIs |
| Trading Terminal | `trading-desk` | Senior Trader Desk | `TradingDesk` | `/api/decision/*` |
| Markets & Research | `marketlab` | Market Lab | `MarketLab` | `/api/market-lab/*`, `/api/fno` |
| Markets & Research | `monitor` | Market Monitor | `MarketMonitor` | `/api/market/monitor` |
| Markets & Research | `scanner` | Stock Scanner | `Scanner` | `/api/scan` |
| Markets & Research | `market-intel` | Market Intelligence | `MarketIntelligence` | `/api/market-intelligence/*` |
| Markets & Research | `fno` | F&O Intelligence | `FnoResearch` | `/api/fno*` |
| Markets & Research | `calendar` | Event Calendar | `EventCalendar` | `/api/events` |
| Markets & Research | `regime` | Regime Monitor | `RegimeMonitor` | `/api/regime` |
| Markets & Research | `mdat-*` | 8 MDE views | `MdOverview` … `MdAgentActivity` | `/api/market-data/*` |
| Markets & Research | `committee` | AI Committee | `Committee` | `/api/committee*` |
| Markets & Research | `recommendations` | Recommendations | `Recommendations` | `/api/recommendations*` |
| Quant Lab | `lab` | Backtest Lab | `BacktestingLab` | `/api/backtest`, `/api/strategies` |
| Quant Lab | `tournament` | Tournament (ROADMAP) | `StrategyTournament` | scaffold |
| Quant Lab | `models` | Model Performance | `ModelPerformance` | `/api/models` |
| Markets & Research | `decision` | Decision Intelligence | `DecisionCenter` | `/api/decision/*` |
| Markets & Research | `pia` | PIA Dashboard | `PiaCenter` | `/api/pia/*` |
| Markets & Research | `suggestions` | Suggestions Centre | `SuggestionsCenter` | `/api/suggestions/*` |
| Markets & Research | `discovery` | Discovery Center | `DiscoveryCenter` | `/api/discovery` |
| Markets & Research | `pipeline` | Pipeline Center | `PipelineCenter` | `/api/pipeline/*` |
| Portfolio | `capital` | Capital Management | `CapitalManagement` | `/api/capital/*` |
| Portfolio | `budget` | Daily Budget | `BudgetManagement` | `/api/budget` |
| Portfolio | `inv-finance` | Owner Financials | `InvFinance` | `/api/office/finance` |
| Portfolio | `inv-assignments` | Assignments | `InvAssignments` | `/api/office/assignments` |
| Portfolio | `inv-reports` | Day-End Reports | `InvReports` | `/api/office/reports` |
| Risk Centre | `risk` | Risk Management | `RiskManagement` | `/api/risk/*` |
| Risk Centre | `approvals` | Approval Centre | `ApprovalCentre` | `/api/approvals` |
| AI Office | `office` | The Office | `AiOfficeHome` (new, reuses `OfficeScene`, `ConversationRail`) | `/api/office/state`, `/api/office/stream` |
| AI Office | `activity` | Live Activity | `AiOfficeActivity` (reuses `ActivityFeed`, `MeetingTranscript`) | `/api/office/state`, `/api/committee/[id]` |
| AI Office | `noticeboard` | Noticeboard | `NoticeboardView` | `/api/noticeboard` |
| AI Office | `telegram` | Telegram | `TelegramView` | `/api/telegram` |
| AI Office | `boss` | Boss Dashboard | `BossDashboard` | `/api/boss/*` |
| AI Office | `chief` | Chief Trading | `ChiefTrading` | `/api/chief/decision` |
| AI Office | `companions` | Companions | `CompanionCenter` | `/api/companions/*` |
| AI Office | `departments` | Department HQ | `DepartmentHQ` | `/api/departments` |
| AI Office | `managercomms` | CEO ↔ Managers | `ManagerComms` | `/api/ceo/messages` |
| AI Office | `ledger` | Decision Ledger | `DecisionLedgerView` | `/api/ledger` |
| AI Office | `knowledge` | Knowledge Center | `KnowledgeCenter` | `/api/knowledge/*` |
| AI Office | `skill-center` | Skill Center | `SkillCenter` | `/api/skills/*` |
| AI Office | `skills` | Skills Centre | `SkillsCentre` | `/api/skills/*` |
| AI Office | `training` | Training Centre | `TrainingCentre` | `/api/learning/*` |
| AI Office | `repo-sync` | Repository & Skills Sync | `RepoSync` | `/api/sync` |
| AI Office | `github` | GitHub Intelligence | `GithubIntel` | GitHub integration |
| Activity & Reports | `operations` | Operations Center | `OperationsCenter` | `/api/ops/*`, `/api/scheduler` |
| Activity & Reports | `audit` | Compliance & Audit | `AuditLog` | `/api/audit`, `/api/events` |
| Activity & Reports | `leaderboard` | Agent Leaderboard | `Leaderboard` | `/api/leaderboard` |
| Quant Lab | `learning` | Learning Intelligence | `LearningIntelligence` | `/api/learning/*` |
| System & Settings | `providers` | Data Providers | `Providers` | `/api/providers` |
| System & Settings | `settings` | Settings | `Settings` | `/api/settings`, `/api/providers`, `/api/auth/recovery/settings` |

## Legacy navigation mapping

Old view keys remain valid: `go(viewKey)` resolves the owning workspace through
`VIEW_WORKSPACE` and selects it. Components that accept a `go` callback
(`Overview`, `MarketLab`) continue to work unchanged.

Former root Office tabs (The Office, Live Activity, Noticeboard, Telegram) map
to AI Office views `office`, `activity`, `noticeboard`, `telegram`.
`OfficeApp` is retained in the repository but is no longer mounted at `/`.
