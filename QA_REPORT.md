# QA REPORT — Project Alpha 2.5D isometric office (2026-11-11)

Role: principal QA engineer + real visitor. Everything below was executed
against the running dev server on this date. Policy: honesty first — failures
are recorded, not hidden.

## 1. Environment & regression suites

| Suite | Result |
|---|---|
| `scripts/api_test.mjs` (54 checks: engine, labels, scan, committee, rec guards, order risk gate, close, journal, portfolio, risk config, kill switch, leaderboard, audit, F&O, office v2) | **54 / 54 PASSED** |
| `next build` (production, standalone) | **PASSED** (28 routes compiled) |
| `tsc --noEmit` (app tree) | clean (examples/scripts sandbox files excluded) |
| `/api/health` | UP · engine 1.0.0 (Python 3.12.16, numpy/pandas/sklearn) · LLM zai breaker closed · providers MOCK+YAHOO up, brokers disabled |

## 2. Defects found & fixed this cycle

1. **ENGINE_SPAWN_FAILED at runtime** (P0) — the server was started with a
   minimal environment, so `python3` resolved to an interpreter without
   pandas; every engine command failed. Fixed by pinning
   `ENGINE_PYTHON=/home/z/.venv/bin/python3` in `.env` and restarting;
   documented in WINDOWS_SETUP.md.
2. **F&O analyst output unpacking bug** (P1, latent) — `fnoAnalyst()` returns
   `{out, ev}` but was assigned as `AnalystOut`, which would crash any
   committee on an F&O-bearing symbol. Fixed (`fnoWrap`).
3. **`/api/paper/journal` 500** (P1) — Prisma `include` on the non-relation
   `PaperTrade.instrument` field. Fixed with an explicit instrument lookup.
4. **`modelRun.metrics` typo** (P2) — metrics live in `metricsJson`; parsed
   correctly now, so the Red Team "NO_EDGE" check actually runs.
5. **Mobile layout blowout** (P0) — responsive grids lacked a base
   `grid-cols-1`, so the implicit track sized to content (654 px inside a
   366 px viewport): scene overflowed, camera controls sat off-screen.
   Fixed; verified scene = 366 px and zoom controls visible at 390 px.
6. UX polish from visitor testing: speech bubbles narrowed + shortened,
   bigger wall clock and market-screen typography, reception sign de-clashed,
   friendlier Telegram delivery rows, near-duplicate overnight posts
   suppressed, message feed deduped by id, tab bar icon-only on mobile,
   larger camera touch targets, min-zoom 0.62 on narrow screens.

## 3. Visitor acceptance test (spec §14)

| # | Criterion | Result | Evidence |
|---|---|---|---|
| 1 | Opening the site shows the isometric office | **PASS** | default route renders the 2:1 isometric scene (VLM-verified rooms, walls, furniture) |
| 2 | Employees connected to real backend agents | **PASS** | 12 avatars; states derived from OfficeTasks/sessions/messages |
| 3 | Visual status reflects actual tasks | **PASS** | MONITOR/COMMITTEE/FORECAST tasks → Analysing/In-meeting/Forecasting chips; failed engine period shows ERROR records |
| 4 | Conversations from real agent outputs | **PASS** | rail shows saved CommitteeMessages with phase/verdict/evidence; no synthetic text |
| 5 | Real meetings with participants | **PASS** | triggered CEO meeting: 7→10 participants entered as they spoke; DECISION + risk verdict recorded |
| 6 | Owner can click and inspect employees | **PASS** | CEO profile: role, weight, task history (incl. FAILED entries), statements with verdicts |
| 7 | Noticeboard shows real CEO announcements | **PASS** | briefing + 4 recommendation cards (NO_TRADE/HOLD) with SIMULATED labels + timestamps |
| 8 | Smooth movement, no furniture clipping | **PASS** | waypoint graph routes via corridors/doors; conference entry through the west door gap |
| 9 | Responsive | **PASS** | 1440 px and 390 px verified (mobile: tabs, zoom controls, wrapping all pass) |
| 10 | Performs on ordinary laptops | **PASS** | CSS/SVG rendering, no rAF loops; SSE-debounced updates |
| 11 | Office available while agents operate | **PASS** | backend scheduler independent of browser |
| 12 | Refresh restores latest state | **PASS** | reload → 12 avatars + 31 rail messages instantly from `/api/office/state` |
| 13 | Disconnected agents clearly shown | **PASS** | SSE loss → "reconnecting" badge + desaturated avatars ("offline" chips) + 12 s polling fallback with 8 s SSE retry |
| 14 | Mock data never presented as live | **PASS** | MOCK/SIMULATED/UNOFFICIAL labels on screen, rail, noticeboard, recommendations |
| 15 | No live trades executable | **PASS** | no order UI in the office shell; paper-only; risk engine blocked a proposal live during testing (DAILY_ORDER_RATE) |

## 4. Honesty audit

- DB audit: **no future-dated bars/news/events**; a visually suspicious
  "12/11/2026" was re-verified as 11/11/2026 (today) in en-IN format.
- The one ENGINE_SPAWN_FAILED period is preserved in the task history as
  FAILED records — not hidden.
- Risk engine veto observed live (order-rate limit) → committee issued
  NO_TRADE. The risk gate is binding.

## 5. Known limitations (labelled, not hidden)

- Prices are seeded MOCK bars (labelled everywhere); Yahoo is UNOFFICIAL and
  informational only. No broker is connected.
- Kronos runs the honest statistical backend (`STATISTICAL`) until the real
  Kronos-mini weights are installed — every forecast states its backend.
- Telegram unconfigured → deliveries recorded as "not configured — delivery
  skipped".
- Realtime uses SSE (Next.js App Router) rather than a separate WebSocket
  server — same event contract, one fewer process.
- Avatar sprites sit above furniture (billboard occlusion compromise);
  furniture is low so this reads naturally.

**Release status: PASS for research/advisory/paper-trading use.** Live trading
remains disabled in code; enabling it would require separate SEBI/broker/exchange
compliance work that does not exist today.
