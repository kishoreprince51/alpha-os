# Alpha OS Frontend Implementation Plan

Status updated: 2026-12-24 (IST). This plan is grounded in the current
App Router and existing API/component architecture. No replacement backend,
fake data source, or duplicate frontend architecture is planned.

## Phases

| Phase | Scope | Status | Exit criteria |
|---|---|---|---|
| 1. Repository audit | Routes, shells, API sources, auth boundary, design tokens, dependencies, worktree | **Complete for inventory; inner-view audit partial** | Audit and route coverage docs exist; user changes recorded and preserved |
| 2. Design system and shell | Tokens, shared shell, sidebar state, global search, accessibility and reduced motion | **In progress** | Shared patterns verified in both shells; keyboard, focus, mobile drawer, and persisted state pass |
| 3. Navigation and responsive layout | Navigation taxonomy, desktop/tablet/mobile layouts, focus and active-route behavior | **Partial** | Every navigation key has an intentional responsive treatment and keyboard operation |
| 4. Dashboard | Portfolio, paper P&L, positions, market, strategies, risk, agents, activity, provenance | **Not started** | Every displayed metric tied to real data, with freshness/provenance and empty/error states |
| 5. Trading pages | Market watch, instruments, paper orders, positions, journal, portfolio, analytics | **Not started** | Existing APIs preserved; actions and filtering tested against actual responses |
| 6. Quant and backtesting | Strategy library, validation, F&O research, backtest and reports | **Not started** | Scaffolded capabilities remain disclosed; charts use returned data only |
| 7. AI agents and research | Agent status, activity, company research, model/provider state | **Not started** | Status reflects backend state; no fabricated running/progress indicators |
| 8. Risk management | Exposure, alerts, rules, kill switch, sizing | **Not started** | Existing deterministic controls unchanged and interaction regression-tested |
| 9. Automation/workflows | Workflow list/detail/retry, scheduler and execution history | **Not started** | Buttons call existing routes; errors and failed states visible |
| 10. Authentication/security UI | Sign-in, setup, password change, existing recovery settings/OTP flow | **Not started** | Current auth contract retained; actual OTP lifecycle verified without exposing secrets |
| 11. Motion and polish | Existing motion library, skeletons, transitions, reduced motion | **Not started** | No duplicate animation framework; restrained motion and reduced-motion verified |
| 12. Accessibility/performance | Keyboard, screen reader semantics, contrast, render/polling review | **Not started** | Focus, contrast, mobile and performance checks reported |
| 13. QA/regression | Typecheck, lint, build, API/UI/E2E, source/provenance checks | **In progress** | Each check labeled passed/failed/blocked/untested with logs/evidence |
| 14. Documentation/delivery | Status, QA, regression and final coverage | **In progress** | Documents reflect implemented state; no unsupported verification claims |

## Phase 1/2 implementation delivered in this pass

- Primary blue/cyan accent tokens were applied in the existing design system.
- Workstation navigation can collapse/expand and saves the preference locally.
- Workstation offers a `Ctrl/⌘+K` command palette for actual view navigation.
- Instrument search uses the existing owner-protected instrument master API;
  selection routes to the existing Market Lab symbol drawer.
- No npm/Bun dependency, database schema, trading rule, or backend API changed.

## Execution constraints

- The working tree contains unrelated shared changes, including in auth/recovery.
  Preserve them; inspect current `git status` before continuing.
- The first repository-wide TypeScript check reported errors inside shared
  uncommitted `src/lib/auth/recovery-service.ts`; a later rerun passed after
  that shared worktree changed. This frontend task did not modify the recovery
  implementation.
- Do not perform visual acceptance by inference from compilation. Use a
  browser at relevant breakpoints once a safe local authenticated session is
  available.
- Do not claim user-requested full redesign completion until every implemented
  view and its controls have passed the coverage and QA gates.
