# AGENT ORGANISATION — The AI Company Roster

**Alpha 3.0**: 57 AI employees across 19 departments + the CEO run Project
Alpha's research office. Every avatar in the office maps to a real backend
role; animations reflect actual task state. Full department/manager table:
ALPHA3_REPORT.md §3; the machine-readable roster is
`src/lib/office/roster.ts`.

## Org chart

```
                          THE OWNER (Chairman)
                          ↔ Telegram two-way line
                                   │
                       THE CEO — Chief Investment Officer
                       (Master Investment Manager · "Atlas" seat)
                                   │
      ┌──────────────┬────────────┼───────────────┬─────────────────┐
      │              │            │               │                 │
 RESEARCH FLOOR   RISK MGMT   SKILLS LAB     COMMITTEE FLOOR    ANNEX
 (market intel,   (Sunita,    (5 agents:      (bull/bear/red    (33 specialists:
  tech/fund/quant  CRO —       discovery,     team + portfolio  data eng, micro-
  F&O + managers)  veto power) evaluation,    construction)     structure, strategy,
                                trainer,                        validation, backtest,
                                versioning)                    macro, corp intel,
                                                                compliance, AI research)
```

## Presence model (honest by design)

- 13 core research agents keep their isometric desks (they run the live
  committee work); the 5 Skills Lab agents sit in the new SKILLS LAB room.
- The remaining 33 specialists work in the department annex: real rows, real
  tasks, real manager messages — rendered in Department HQ and the Agent
  Directory, never as decorative floor avatars. IDLE means idle.

## The Skills Lab (department 19 — the Alpha 3.0 flagship)

- **Dr. Nandini — Skills Development Manager** (`SKILLS_DEV_MANAGER`):
  consolidates evaluations into CEO recommendations; owns the upgrade
  lifecycle. Cannot deploy anything.
- **Omkar — GitHub Skills Discovery Agent** (`GITHUB_DISCOVERY_AGENT`):
  inspects the 15 initial repositories + ≥10 new ones per cycle; classifies
  them (skill library / source / package / docs / example / research —
  never "all skills"); rate-limit aware.
- **Rekha — Skills Evaluation & Security Agent** (`SKILLS_EVALUATION_AGENT`):
  25/20/15/15/15/10 scoring (relevance/quality/docs/testing/security/
  maintenance) with per-check evidence; ≥75 proceeds to controlled testing.
- **Guru — Agent Skill Trainer** (`SKILL_TRAINER_AGENT`): gap analysis,
  deterministic training batteries, old-vs-new benchmarks. NEVER activates
  production upgrades — the Owner does, after approval.
- **Vidya — Skills Performance & Version Control Agent**
  (`SKILLS_VERSION_AGENT`): versions, assignments, rollback versions,
  regression notes.

## Meeting workflow (CEO-chaired) — unchanged

1. CEO creates a meeting (`CommitteeSession`). Participants walk to the
   conference room (visual = state).
2. Analysts present (ANALYSIS phase, deterministic numbers).
3. Bull vs Bear debate (LLM with template fallback; grounding-audited).
4. Trade draft (deterministic ATR frame).
5. Risk gate — binding Python verdict (RISK phase). **The LLM cannot
   override it.**
6. Red Team audit — veto on ungrounded numbers / stale data (AUDIT phase).
7. CEO decision recorded → recommendation persisted with full evidence →
   Decision Accountability Ledger entry (expected vs actual, never
   rewritten) → noticeboard + Telegram publish.

Meeting types: MORNING_BRIEFING, STOCK_REVIEW (auto on ±1.5% moves),
FNO_STRATEGY, BULL_VS_BEAR, RISK_APPROVAL, EMERGENCY, EOD_REVIEW, PREP_REVIEW
(off-hours preparation, max 1/day).

## State contract (backend → avatar animation)

| State | Meaning (real condition) |
|---|---|
| IDLE | no running task, no recent message |
| ANALYSING / READING_NEWS / RUNNING_FORECAST | RUNNING OfficeTask of that kind |
| DISCUSSING | a CommitteeMessage saved in the last 3 minutes |
| ATTENDING_MEETING / CHAIRING | live CommitteeSession participant |
| PREPARING_REPORT | briefing/review/telegram task running |
| COMPLETED / ERROR | task finished/failed within the display window |

Disagreement is allowed and expected — the weighted vote counts bull AND bear
analysts; the Bear Researcher is never silenced. Agents never fabricate human
emotions; visual "coffee lounge" ambience is scenery, not claims about AI.

## Physical presence in the isometric office (v2.5)

Every employee has a desk (floor coordinates in `roster.ts`). When a meeting
goes live, participants **walk** to the conference room through the waypoint
graph (`nav.ts`) — entering in the order of their first saved message, taking
the six seats around the table (CEO at the head) and standing at the corner
overflow spots when the table is full. When the meeting ends they walk back
to their desks. The current speaker gets a cyan highlight ring and the
conference screen shows their name; an agent whose LLM call is in flight
shows typing dots — nothing else ever animates as "working".

Ambient coffee strolls are the ONLY decorative movement, restricted to agents
whose real state is IDLE for 3+ minutes, capped at two simultaneous walkers,
and never reflected as activity in any panel.
