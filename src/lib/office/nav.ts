/**
 * OFFICE NAVIGATION — isometric geometry + waypoint graph.
 *
 * Pure data & math, safe on client and server. The scene is a 1000×600 design
 * space; the floor is a 2:1 isometric diamond parameterised by "floor percent"
 * coordinates (x ∈ [0,100], y ∈ [0,100]) — the same coordinates used by the
 * roster desks, conference seats and room rectangles.
 *
 * Movement: employees walk along the WAYPOINT GRAPH below. Edges follow
 * corridors and room aisles so nobody walks through desks, walls or the
 * conference table. Paths are computed with Dijkstra.
 */

export type Pt = { x: number; y: number };

/** Design-space size of the isometric scene. */
export const SCENE_W = 1000;
export const SCENE_H = 600;

/** Floor-percent point → design-space px. */
export function iso(x: number, y: number): [number, number] {
  return [500 + (x - y) * 4.55, 80 + (x + y) * 2.35];
}

export function dist(a: Pt, b: Pt): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/* ────────────────────────── waypoint graph ────────────────────────── */

const N = (x: number, y: number): Pt => ({ x, y });

export const NODES: Record<string, Pt> = {
  // top corridor (between the north wall rooms row edge and the room row)
  T1: N(6, 10.5), T2: N(13, 10.5), T3: N(25.5, 10.5), T4: N(44, 10.5),
  T5: N(47, 10.5), T6: N(58, 10.5), T7: N(66, 10.5),
  // west vertical corridor (between the left room column and the centre)
  L1: N(25.5, 20), L2: N(25.5, 33), L3: N(25.5, 45), L4: N(25.5, 58),
  L5: N(25.5, 70), L6: N(25.5, 82),
  // mid vertical corridor (between quant/risk rooms and the committee floor)
  M1: N(47, 20), M2: N(47, 33), M3: N(47, 45), M4: N(47, 58),
  M5: N(47, 70), M6: N(47, 82),
  // committee floor (open, rug)
  C1: N(54, 50), C2: N(54, 61), C3: N(54, 72),
  // strip west of the conference room + its west door
  G1: N(64, 35.5), W1: N(59, 45), WD: N(59, 56), W3: N(59, 68),
  // inside the conference room (walkways around the table)
  K1: N(64.5, 48.5), K2: N(64.5, 67.5), K3: N(84, 68),
  // CEO cabin west door + interior
  DX: N(67.5, 20), CX: N(76, 22),
  // corridor to the coffee lounge + its west door + interior
  B1: N(61, 74), B2: N(66, 78), DF: N(71, 80), CF: N(79, 84),
  // reception
  RP: N(6, 5),
  // room aisles
  RA_MI: N(13, 38),   // market intelligence
  RA_RD: N(13, 58),   // research desks
  RA_FO: N(13, 84),   // F&O
  RA_QT: N(44, 38),   // quant research
  QI: N(37, 41),      // quant room south aisle
  RA_RK: N(34, 84),   // risk management
};

const EDGE_LIST: [string, string][] = [
  // top corridor
  ["T1", "T2"], ["T2", "T3"], ["T3", "T4"], ["T4", "T5"], ["T5", "T6"], ["T6", "T7"],
  // west corridor
  ["T3", "L1"], ["L1", "L2"], ["L2", "L3"], ["L3", "L4"], ["L4", "L5"], ["L5", "L6"],
  // mid corridor
  ["T5", "M1"], ["M1", "M2"], ["M2", "M3"], ["M3", "M4"], ["M4", "M5"], ["M5", "M6"],
  // cross corridors
  ["L3", "M3"], ["L5", "M5"],
  // reception
  ["T1", "RP"],
  // market intelligence room
  ["T2", "RA_MI"], ["RA_MI", "L3"],
  // research desks room
  ["RA_MI", "RA_RD"], ["L4", "RA_RD"],
  // F&O room
  ["L6", "RA_FO"],
  // quant room
  ["T4", "RA_QT"], ["QI", "RA_QT"], ["M2", "QI"],
  // risk room
  ["L6", "RA_RK"], ["M6", "RA_RK"],
  // committee floor
  ["M3", "C1"], ["M4", "C2"], ["M5", "C3"], ["C1", "C2"], ["C2", "C3"],
  ["L4", "C2"],
  // conference approach + door + interior walkways
  ["T7", "DX"], ["DX", "G1"], ["G1", "W1"], ["W1", "WD"], ["WD", "W3"], ["W3", "B1"],
  ["C2", "WD"], ["WD", "K1"], ["WD", "K2"], ["K2", "K3"],
  // CEO cabin
  ["DX", "CX"],
  // coffee lounge
  ["B1", "B2"], ["B2", "DF"], ["DF", "CF"], ["C3", "B1"],
];

/* adjacency + Dijkstra */
const ADJ: Map<string, { to: string; w: number }[]> = (() => {
  const m = new Map<string, { to: string; w: number }[]>();
  for (const [a, b] of EDGE_LIST) {
    const w = dist(NODES[a], NODES[b]);
    if (!m.has(a)) m.set(a, []);
    if (!m.has(b)) m.set(b, []);
    m.get(a)!.push({ to: b, w });
    m.get(b)!.push({ to: a, w });
  }
  return m;
})();

function dijkstra(from: string): { prev: Map<string, string>, cost: Map<string, number> } {
  const cost = new Map<string, number>([[from, 0]]);
  const prev = new Map<string, string>();
  const visited = new Set<string>();
  const queue = new Set<string>([from]);
  while (queue.size) {
    let cur = "";
    let best = Infinity;
    for (const q of queue) {
      const c = cost.get(q) ?? Infinity;
      if (c < best) { best = c; cur = q; }
    }
    queue.delete(cur);
    visited.add(cur);
    for (const e of ADJ.get(cur) ?? []) {
      if (visited.has(e.to)) continue;
      const nc = best + e.w;
      if (nc < (cost.get(e.to) ?? Infinity)) {
        cost.set(e.to, nc);
        prev.set(e.to, cur);
        queue.add(e.to);
      }
    }
  }
  return { prev, cost };
}

function nearestNode(p: Pt): string {
  let best = "";
  let bestD = Infinity;
  for (const [id, q] of Object.entries(NODES)) {
    const d = dist(p, q);
    if (d < bestD) { bestD = d; best = id; }
  }
  return best;
}

/**
 * Walkable path from `a` to `b` (floor-percent points). Returns the waypoint
 * list INCLUDING a and b. Movement between adjacent waypoints is always along
 * graph edges or short room-aisle stubs — never through furniture.
 */
export function findPath(a: Pt, b: Pt): Pt[] {
  const start = nearestNode(a);
  const goal = nearestNode(b);
  // same room / very close — direct step (short stub, visually safe)
  if (start === goal || dist(a, b) < 7) return [a, b];
  const { prev } = dijkstra(start);
  const chain: string[] = [];
  let cur: string | undefined = goal;
  while (cur && cur !== start) { chain.unshift(cur); cur = prev.get(cur); }
  if (cur !== start) return [a, b]; // unreachable — fall back to direct
  const pts: Pt[] = [a];
  for (const id of chain) pts.push(NODES[id]);
  pts.push(b);
  return pts;
}

/** Walking speed in floor-percent units per second (tuned for readability). */
export const WALK_SPEED = 26;

/** Duration (ms) to walk a segment, clamped to keep tiny hops visible. */
export function legMs(a: Pt, b: Pt, speed = WALK_SPEED): number {
  return Math.max(380, Math.round((dist(a, b) / speed) * 1000));
}

/* ── Desk access stubs — where each employee stands/walks from their desk ── */
export const DESK_STUBS: Record<string, Pt> = {
  MARKET_ANALYST: N(9, 38),
  NEWS_ANALYST: N(19, 38),
  TECHNICAL_ANALYST: N(9, 68),
  FUNDAMENTAL_ANALYST: N(19, 68),
  QUANT_ANALYST: N(32, 38),
  KRONOS_SPECIALIST: N(38.5, 41),
  FNO_SPECIALIST: N(9, 88.5),
  BULL_RESEARCHER: N(50, 66.5),
  BEAR_RESEARCHER: N(57.5, 66.5),
  RED_TEAM: N(54, 76.5),
  RISK_MANAGER: N(34.5, 88.5),
  MASTER_MANAGER: N(82, 29),
};

/** Focus targets for the camera (floor coords + zoom). */
export const FOCUS_ZONES: Record<string, { at: Pt; s: number }> = {
  ceo: { at: N(83, 20), s: 1.7 },
  meeting: { at: N(74, 57), s: 1.55 },
  coffee: { at: N(84, 87), s: 1.6 },
  board: { at: N(40, 5), s: 1.55 },
  committee: { at: N(54, 61), s: 1.35 },
};
