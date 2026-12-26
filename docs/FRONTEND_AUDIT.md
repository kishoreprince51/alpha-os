# Alpha OS Frontend Audit

Audit date: 2026-12-24 (IST)  
Branch: `release/github-publication`  
HEAD observed: `9c57bb9` (`fix(ui): connect workstation, fix lint errors and harden standalone build`)

## Scope and repository state

The application is a Next.js 16.5 App Router project. The frontend is not a
collection of separate route pages: `/` is an owner-facing Office shell with an
in-memory **Workstation** switch to the larger research/trading workspace. The
route inventory currently contains four `page.tsx` files and 180 API
`route.ts` files.

The working tree was already dirty before frontend edits. Existing changes
include `package.json`, `bun.lock`, `prisma/schema.prisma`, `src/proxy.ts`,
auth-recovery API/library files, and audit reports. These changes were not
reverted or edited as part of this frontend task. Re-check `git status` before
any later work on authentication or recovery.

## Entry points and route model

| URL | Entry point | Current responsibility |
|---|---|---|
| `/` | `src/app/page.tsx` → `OfficeApp` | Office tabs, conversations, activity, noticeboard, Telegram, settings, Market Lab, Capital, and Workstation toggle |
| `/login` | `src/app/login/page.tsx` → `LoginForm` | First-owner setup or password sign-in; same-origin `next` path validation |
| `/market-lab` | `src/app/market-lab/page.tsx` → `MarketLab` | Standalone market research interface |
| `/capital` | `src/app/capital/page.tsx` → `CapitalManagement` | Standalone capital administration |

`src/app/layout.tsx` supplies Geist fonts, metadata, global CSS, and toasts.
`src/proxy.ts` enforces the owner-session gate according to its public-path
allowlist; backend route handlers also apply their own authorization where
required. The login form sends credentials to `/api/auth/setup` or
`/api/auth/login` and does not persist the password or session token in browser
storage.

## Application shells and design system

- `OfficeApp` is the primary root shell. It has seven primary tabs, department
  overlays, a CEO chat, an employee panel, office-state SSE with a 12-second
  polling fallback, an IST clock, theme toggle, and a Workstation entry.
- `AlphaApp` is the workstation shell with 52 view keys in grouped navigation.
  It includes a mobile drawer, active-view styling, a health fetch, theme
  toggle, and roadmap badges for scaffolded entries.
- `MarketLab` and `CapitalManagement` also mount as standalone pages.
- `src/app/globals.css` already defines dark/light CSS variables, type and chart
  tokens, focus treatment, grid/surface utilities, and reduced-motion rules.
  This task changes the primary accent tokens from emerald to blue/cyan while
  retaining semantic green/red/amber uses.
- Dependencies already include Radix Dialog, `motion`, `framer-motion`, and
  `lightweight-charts`; no frontend dependency was added.

## Existing data and API connections

The main shells use `/api/office/state`, `/api/office/stream`, and `/api/health`.
The visible feature modules call existing server routes rather than rendering
locally fabricated values. Examples include:

| Feature area | Existing data/API sources |
|---|---|
| Overview and system health | `/api/health`, `/api/regime`, `/api/paper/portfolio`, `/api/recommendations`, `/api/committee` |
| Market research | `/api/market-lab/overview`, `/api/market-lab/symbol`, `/api/instruments`, `/api/market/monitor`, `/api/scan`, `/api/strategies`, `/api/fno` |
| Committee and recommendations | `/api/committee`, `/api/committee/run`, `/api/committee/[id]`, `/api/recommendations` and decision endpoints |
| Paper trading and risk | `/api/paper/*`, `/api/backtest`, `/api/risk/*`, `/api/trades`, `/api/decision/*` |
| Capital and owner-office finance | `/api/capital/*`, `/api/office/finance`, `/api/office/assignments`, `/api/office/reports` |
| Agents and company activity | `/api/office/state`, `/api/office/agent/[id]`, `/api/companions/*`, `/api/leaderboard`, `/api/communication/*`, `/api/ceo/*` |
| Pipeline, knowledge, learning, and skills | `/api/pipeline/*`, `/api/knowledge/*`, `/api/learning/*`, `/api/skills/*`, `/api/validation/strategy` |
| Market-data operations | `/api/market-data/*`, including overview, sources, quotes, quality, history, connections, and activity |
| Administration | `/api/providers`, `/api/settings`, `/api/events`, `/api/audit`, `/api/telegram`, `/api/auth/*` |

`MarketLab` documents its actual source labels and uses stored instrument/bar
data, stored strategies, paper portfolio, risk state, and F&O endpoints. The
standalone dashboard and office data path have not been comprehensively
inspected for every provider/freshness label in this pass.

## Findings

### Implemented and connected

- Four URL pages are present and each has a real entry point.
- Office and Workstation are both reachable; neither replaces the other.
- The Workstation maps its 52 navigation keys to concrete view components.
- The root shell displays actual office state, SSE/poll status, risk kill-switch
  state, and actual activity/messages.
- Major trading, market, risk, paper, capital, skills, pipeline, and system
  views have existing API integrations (see [page coverage](./FRONTEND_PAGE_COVERAGE.md)).
- Login has password visibility, setup/sign-in validation, loading/error states,
  and server-side owner authentication.

### Gaps and risks to address in later phases

- Inner views have not each received an independent visual, mobile, keyboard,
  and empty/error-state audit.
- Workstation navigation is local component state rather than shareable URL
  routes; a refresh returns to the default view.
- The two shells duplicate branding, status, theme, and navigation patterns.
- Before this task, Workstation had no persistent collapsed-sidebar mode or
  global command palette. A first implementation of both is now present.
- Numerous views share large client components; component boundaries and
  repeated visual patterns need a measured follow-up, not a rewrite.
- Workstation service chips now read the canonical `/api/health` component
  statuses; detailed provider freshness/source display remains a follow-up.
- Roadmap-marked Backtest Lab and Tournament entries are explicitly scaffolded;
  they must not be presented as complete execution features.
- The login page supports setup/sign-in. Recovery settings are present in
  existing Settings code and the shared worktree contains newly-added recovery
  endpoints, but OTP delivery and full recovery flows were not end-to-end
  verified here. No authentication/recovery backend files were changed.
- Existing UI reports are not a substitute for a fresh browser pass at desktop,
  tablet, and mobile breakpoints.

## Changes made in this task

- Added persistent collapse/expand behavior to the Workstation sidebar.
- Added `Ctrl/⌘+K` command palette search over actual Workstation navigation
  entries and the owner-authorized `/api/instruments?q=...` endpoint.
- Selecting an instrument opens its existing Market Lab symbol view and
  fetches data through its existing Market Lab endpoint.
- Connected the Workstation engine, LLM, and market-data chips to the actual
  `/api/health` component status, including explicit unavailable and
  unverified states instead of a green synthetic-data status.
- Shifted the global primary accent tokens to restrained blue/cyan.
- Kept backend contracts, order/risk calculations, authentication behavior,
  and simulated/live-trading controls unchanged.

## Out of scope for this pass

This is a first audited implementation phase, not acceptance of the
requested complete redesign. The full view-by-view redesign, visual review,
cross-breakpoint interaction testing, and complete end-to-end verification
remain in the plan and are reported separately.

## 2026-12-25 redesign pass — unified shell + Trading Terminal

Baseline kept as above. This pass implements the requested product redesign
without duplicating any existing feature:

- **One unified shell** (`src/components/alpha/shell.tsx`) mounted at `/`
  replaces the two disjoint shells. Global header (brand, 9 workspace tabs,
  service chips, IST clock, `PAPER · LIVE DISABLED`, kill switch, search,
  theme), collapsible sidebar, breadcrumb, skip link and command palette.
- **Nine workspaces** (Overview, Terminal, Markets, Research, Portfolio,
  Risk Centre, AI Office, Activity & Reports, System) group all 53 legacy
  views. Each existing view key still resolves through `go(viewKey)`.
- **Office tabs moved into AI Office workspace**: The Office, Live Activity,
  Noticeboard and Telegram reuse the existing `OfficeScene`,
  `ConversationRail`, `ActivityFeed`, `MeetingTranscript`, `NoticeboardView`
  and `TelegramView` with the same `/api/office/state` SSE contract.
- **New Trading Terminal** (`src/components/alpha/terminal.tsx`): watchlist,
  1D/5M chart via existing `PriceChart` and `/api/market-lab/symbol`, order
  ticket on the existing `/api/paper/orders` contract, pre-trade risk check,
  estimated capital impact, estimated charges from the new
  `POST /api/paper/estimate` (engine `paper.charges`), positions and recent
  orders, drag-resizable columns.
- **Deep-linkable views**: `#/workspace/view` survives refresh.
- **Instrument handoff** from command palette now opens the Trading Terminal.
- Kept: `/login`, `/market-lab`, `/capital`; Paper Trading ticket markup;
  kill switch controls; Settings sign-out; all risk/capital rules; live
  trading disabled in code. No dependency, schema or financial calculation
  changed.
- Design documents: `docs/design/ALPHA_OS_PRODUCT_UX_SPEC.md`,
  `ALPHA_OS_INFORMATION_ARCHITECTURE.md`, `ALPHA_OS_DESIGN_SYSTEM.md`,
  `ALPHA_OS_SCREEN_COVERAGE.md`, `ALPHA_OS_UX_DECISION_LOG.md`.
- Verification evidence: `docs/FRONTEND_QA_REPORT.md` and
  `docs/FRONTEND_REGRESSION_REPORT.md` (updated).
