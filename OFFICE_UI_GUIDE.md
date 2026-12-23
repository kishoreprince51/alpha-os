# OFFICE UI GUIDE — the 2.5D isometric Project Alpha office

The owner-facing product is a **virtual office**, not a dashboard. Four surfaces
only: **The Office**, **Live Activity**, **Noticeboard**, **Telegram**. The CEO
is reachable through the `Ask CEO` chat. Department tooling opens from office
room hotspots when deeper research artifacts are needed.

## The isometric scene

- **Perspective** — true 2:1 isometric projection (SVG + HTML overlays) in a
  1000×600 design space. Floor coordinates are percentages (`x ∈ [0,100]`,
  `y ∈ [0,100]`) shared by the roster desks, conference seats and furniture, so
  positions are one coordinate system end-to-end (`src/lib/office/nav.ts`).
- **Environment** — warm wooden floor, north + west walls with windows and
  light shafts, glass-partitioned rooms with standing signs, employee desks
  with glowing monitors, a glass conference room with a presentation screen,
  CEO cabin, reception with α branding, coffee lounge (machine with steam,
  round table, sofa, hall-of-fame frames), bookshelves with book spines,
  plants, a wall clock showing real IST time, a **market screen on the north
  wall showing the real (labelled) NIFTY50 / BANKNIFTY / INDIAVIX bars**, and
  a clickable physical noticeboard.
- **Every room sign is a real hotspot** into actual functionality
  (Market Intelligence → market monitor, Quant Research → models, etc.).
  Nothing opens that is not backed by the backend.

## Camera

| Control | Effect |
|---|---|
| Scroll / pinch | zoom toward the pointer (0.42×–3×) |
| Drag | pan |
| `−` / `+` / fit buttons | zoom out / in / fit the whole office |
| CEO · Meeting · Lounge · Board chips | cinematic focus on that zone |
| Click an employee | opens the profile **and** focuses the camera on them |

On narrow screens (<640 px) the initial fit keeps a minimum zoom of 0.62 and
centres the floor so signs stay readable; the owner pans freely.

## Employees — real states drive everything

Each of the 12 employees is a billboard avatar whose pose, position and chips
come from `computeOfficeState()` — derived from running `OfficeTask`s, live
`CommitteeSession`s and saved messages. **Nothing visual is fabricated.**

| Backend state | Visual |
|---|---|
| IDLE | seated, slow breathing |
| ANALYSING / READING_NEWS / RUNNING_FORECAST / PREPARING_REPORT | seated, arms typing, monitor glow |
| DISCUSSING | speech bubble with the agent's actual last message; cyan speaker ring |
| ATTENDING_MEETING | walks to and sits at a conference seat |
| CHAIRING | CEO walks to the head of the table |
| COMPLETED | teal state chip |
| ERROR | red pulse ring; the failed task is visible in the profile |
| LLM call in flight | three typing dots above the head (only while the call runs) |
| SSE disconnected | avatars desaturated, chip reads `offline`, `reconnecting` badge |

**Movement** follows the waypoint graph in `nav.ts` (Dijkstra): corridors and
room aisles only — never through desks, walls or the conference table. Agents
walk to the conference room as they join a live meeting (in order of their
first message), stand at overflow spots when the six side seats are taken, and
return to their desks when it ends. Reduced-motion users get instant
repositioning.

**Ambient coffee strolls** — an employee who has been genuinely IDLE for 3+
minutes may occasionally stroll to the coffee lounge and back. This is purely
visual ambiance (their chip keeps showing the real state) and never touches
backend execution.

## Live conversation rail

Persistent right-hand panel (stacked below the scene on mobile):

- **Meeting card** — live title, participant chips, current speaker highlight,
  "Watch live transcript" jump.
- **Conversation tab** — full saved messages with phase badges
  (ANALYSIS/DEBATE/RISK/AUDIT/DECISION), verdict chips, IST timestamps,
  expandable evidence JSON, transcript links, clickable names. Compact rows
  for tasks, noticeboard posts and Telegram deliveries. Auto-follows the
  newest messages; "jump to latest" appears when you scroll up.
- **Team tab** — every employee with real state and current task.
- **Typing indicator** — shown only while an agent's LLM call is actually in
  flight (server-side `typing` registry around every `llmJson` call).

## Responsive behaviour

- **Desktop (≥1280 px)** — large office + persistent conversation rail.
- **Laptop** — same layout, slightly tighter.
- **Tablet / mobile** — icon-only tab bar, focused office view (min zoom 0.62),
  stacked conversation rail, `Departments` directory remains available.
- `prefers-reduced-motion` disables all ambient CSS animations and walking.

## Performance rules

No per-frame JS loops; movement is CSS-transition based; ambient animations
are pure CSS; SSE events trigger debounced (900 ms) state refreshes; the
backend runs independently of any open browser.
