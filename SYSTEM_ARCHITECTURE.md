# SYSTEM ARCHITECTURE — Project Alpha v2 (Autonomous AI Investment Office)

> Owner-facing product: a virtual office where autonomous AI employees research
> Indian markets, hold meetings, and deliver conclusions through the CEO.
> Status labels: **VERIFIED** (executed in this environment), **PARTIAL** (coded,
> not exercisable here), **SCAFFOLD** (declared roadmap).

## 1. Product shape

The visitor (owner) sees four surfaces — no research-tool dashboard:

| Surface | What it is | Backing |
|---|---|---|
| **The Office** | Animated 2.5D office: rooms, desks, employee avatars driven by real backend states | `/api/office/state`, SSE `/api/office/stream` |
| **Live Activity** | Real conversation timeline: meeting messages, tasks, noticeboard posts, telegram deliveries; full meeting replay | `CommitteeMessage`, `OfficeTask`, `NoticeboardPost`, `TelegramDelivery` tables |
| **Noticeboard** | CEO daily message, events, active research, final recommendations, announcements, daily performance | `NoticeboardPost` (kinds: CEO_MESSAGE / EVENTS / RESEARCH / RECOMMENDATION / ANNOUNCEMENT / PERFORMANCE / ALERT) |
| **Telegram** | CEO's outbound channel: connect, quiet hours, delivery log | `TelegramConfig`, Bot API (server-side token only) |

Plus a **CEO chat** panel ("Ask CEO") answering strictly from company records,
and a **Departments** directory hosting the 16 deep-dive research rooms (all
v1 functionality preserved, one level below the office).

### The 2.5D isometric layer (v2.5)

- **`src/lib/office/nav.ts`** — isometric geometry (`iso(x,y) → px` in a
  1000×600 design space), the **waypoint graph** (corridors, room aisles,
  conference walkways with a west door) and **Dijkstra pathing**. Employee
  movement only ever follows graph edges — no walking through desks, walls
  or the conference table. Camera focus targets live here too.
- **`src/components/office/scene.tsx`** — the isometric SVG office (walls,
  windows, rooms, furniture, wall clock, noticeboard, real-ticker market
  screen) plus the **camera system**: wheel/pinch zoom, drag pan, fit,
  zone focus (CEO / Meeting / Lounge / Board). Avatars are HTML billboards
  in the same transformed layer.
- **`src/components/office/avatar.tsx`** — self-contained waypoint walker:
  when an agent's real target changes (desk ⇄ conference seat ⇄ ambient
  coffee), it computes a path and walks it leg-by-leg; pose (sit/stand/walk),
  typing dots, speaker ring, error ring and offline desaturation all map to
  backend state. Reduced-motion users reposition instantly.
- **`src/components/office/conversation-rail.tsx`** — the persistent live
  conversation panel (meeting card with speaker highlight, full messages
  with phase/verdict/evidence, typing indicator, Team tab, auto-follow).
- **Typing events (truthful)** — `setTyping()` in the bus registers an agent
  as typing **only while its `llmJson` call is actually in flight** (bull /
bear / red team / master decision / CEO briefing & EOD). The registry is
  transient with a 90 s self-expiry guard.

## 2. Runtime topology

```
┌──────────────────────── Next.js 16 server (bun) ────────────────────────┐
│  React 19 client (office UI, motion animations, SSE consumer)           │
│  API routes (34): office/*, noticeboard, ceo/chat, telegram, scheduler, │
│                   kronos + all v1 routes (committee, risk, paper, …)    │
│  Autonomous scheduler (src/lib/office/scheduler.ts, started by          │
│  instrumentation.ts on boot — global-guarded, restart-safe)             │
│  Committee orchestrator (LangGraph-style state machine, v1, extended    │
│  with meeting metadata + bus events)                                    │
│  LLM layer (zai | ollama, circuit breaker, JSON-strict, budgeted)       │
│  Prisma ↔ SQLite (single-writer rule: only Next.js writes)             │
└──────────────┬──────────────────────────────────────────────┬───────────┘
               │ JSON over stdio (ENGINE_MODE=cli)            │ HTTP opt
               ▼                                              ▼
   Python deterministic engine (engine/)              services/kronos_service.py
   indicators · scan · regime · quant · fno ·          standalone Kronos CLI
   risk · paper · events · forensic · kronos            (same alpha.kronos)
```

**Why SSE instead of raw WebSocket:** the office needs server→client push only.
Server-Sent Events ride the existing Next.js route handler (no custom server),
survive dev hot-reload, and the client (v2.5) reconnects automatically: on
stream error it falls back to 12 s polling and retries the EventSource every
8 s, flipping the UI to a visible "reconnecting" state with desaturated
avatars while it is down. For multi-process deployments the bus
(`src/lib/office/bus.ts`) is the single seam to swap for Redis pub/sub.

## 3. Autonomy model (the company runs itself)

`src/lib/office/scheduler.ts` — a 30 s tick loop, IST-aware:

| Phase (IST, Mon–Fri) | Behaviour |
|---|---|
| PRE_MARKET 08:00–09:15 | Morning briefing: provider connectivity, indices, events, universe scan, Kronos index forecast → CEO message (LLM, grounded; deterministic fallback), noticeboard posts, Telegram |
| OPEN 09:15–15:30 | Monitor cycle every 5 min; significant move (±1.5%) on top-12 caps → CEO convenes an opportunity-review meeting (max 3/day, 20-min cooldown) |
| POST_MARKET 15:30–17:30 | End-of-day review: decisions vs market, resolved predictions, paper P&L → daily report |
| CLOSED / WEEKEND | 30-min watch: provider health + upcoming events (no LLM) |

- **Boot catch-up (VERIFIED):** if the server restarts and no briefing exists
  for the IST day, the CEO runs one within 45–90 s. Recovery, not fabrication.
- **Off-hours prep meeting (VERIFIED):** at most one extra research meeting per
  day outside market hours, labelled PREP_REVIEW.
- **Kill switch:** engages a hard research halt — no meetings, no briefings; a
  noticeboard ALERT explains why.
- **Durability:** state in `SchedulerState`; a `busy` flag prevents concurrent
  cycles; failures mark tasks FAILED, post an honest error notice, and retry on
  the next tick.
- **Token discipline:** briefing ≤ 2 LLM calls, EOD ≤ 1, committee ≤ 4 per
  meeting; everything else is deterministic Python.
- Disable with `ALPHA_AUTONOMY=off` (manual/diagnostic mode).

## 4. Truthfulness architecture (non-negotiable)

1. **Employee states are derived, never invented** — `computeOfficeState()`
   maps RUNNING tasks → ANALYSING/READING_NEWS/…, live sessions → meeting
   seats, recent messages → DISCUSSING, failures → ERROR, nothing → IDLE.
2. **Conversations are real records** — every speech bubble is an actual
   `CommitteeMessage` row with agent id, timestamp, session id; replay survives
   restarts.
3. **Data labels everywhere** — SIMULATED / UNOFFICIAL / LIVE / DISABLED on
   every price, post and briefing. Stale bars (>72 h) hard-block
   recommendations via the Red Team veto (v1 rule, unchanged).
4. **Kronos honesty** — the forecast always reports which backend produced it
   (KRONOS_MINI vs STATISTICAL fallback); forecasts are scenario bands with
   walk-forward validation, never guaranteed prices.
5. **No live trading** — unchanged v1 red line: broker adapters exist but are
   code-disabled; paper trading only.

## 5. Data model additions (v2)

`OfficeTask`, `NoticeboardPost`, `TelegramConfig`, `TelegramDelivery`,
`KronosForecastRow`, `SchedulerState`, `OfficeChat`; `CommitteeSession` gains
`meetingType`, `title`, `triggeredBy`. Migration: `bun run scripts/migrate_office.ts`.

## 6. Deployment notes

- Dev: `bun run dev` (scheduler auto-starts). Prod: `bun run build && bun run start`.
- **`ENGINE_PYTHON`** must point at the interpreter that has the engine libs
  (numpy/pandas/scikit-learn) whenever the server is started from a minimal
  environment — otherwise every engine call fails with ENGINE_SPAWN_FAILED
  (see WINDOWS_SETUP.md).
- SQLite is the workspace DB; for multi-user production use the provided
  docker-compose path to PostgreSQL (Prisma schema is portable).
- Engine stays stateless compute; scale it horizontally behind `ENGINE_MODE=http`.
