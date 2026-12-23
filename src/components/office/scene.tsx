"use client";

/**
 * THE OFFICE — a true 2.5D isometric scene (SVG furniture/rooms, HTML-overlay
 * billboard avatars). Every room sign is a real hotspot into actual backend
 * functionality; every avatar position/pose comes from real backend state;
 * movement follows the waypoint graph in lib/office/nav.ts. The camera
 * supports zoom, pan, pinch, fit and zone focus. The wall clock shows real
 * IST time and the market screen shows real (labelled) index bars.
 */
import * as React from "react";
import { motion } from "motion/react";
import { useReducedMotion } from "motion/react";
import { Plus, Minus, Maximize, Crown, Users, Coffee, ClipboardList } from "lucide-react";
import { AgentAvatar, type AvatarTarget } from "./avatar";
import {
  ROSTER, ROSTER_BY_ROLE, CONFERENCE_SEATS, CONFERENCE_OVERFLOW, COFFEE_SPOTS,
  type AgentView,
} from "@/lib/office/roster";
import {
  iso, SCENE_W, SCENE_H, FOCUS_ZONES, type Pt,
} from "@/lib/office/nav";
import { cn } from "@/lib/utils";

/* ────────────────────────── palette ────────────────────────── */
const P = {
  bg: "#16110c",
  floor: "#8a6440", plank: "rgba(58,36,19,0.28)",
  wallN: "#2a2018", wallW: "#231a13", wainscot: "#3a2c1f", wallTop: "#4a3b2f",
  wood: "#7a5230", woodHi: "#936a3d", woodDark: "#5d3d22", deskTop: "#a1703f",
  glass: "rgba(148,197,255,0.10)", glassHi: "rgba(148,197,255,0.30)",
  sign: "#f5ead2", signTxt: "#4a3b2f",
  plant: "#2f7d4f", plantAlt: "#3c9763", pot: "#9a5b3c",
  screen: "#0e7490", screenGlow: "#67e8f9",
  metal: "#334155", coffee: "#b45309",
  rug: "rgba(122,72,58,0.42)",
};

type Pt3 = [number, number];
const lerp = (a: Pt3, b: Pt3, t: number): Pt3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const poly = (pts: Pt3[]) => pts.map((p) => p.join(",")).join(" ");
const up = (p: Pt3, h: number): Pt3 => [p[0], p[1] - h];

/* ────────────────────────── isometric primitives ────────────────────────── */

function IsoBox({ x, y, w, d, h, top, l, r, stroke, className, opacity }: {
  x: number; y: number; w: number; d: number; h: number;
  top: string; l: string; r: string; stroke?: string; className?: string; opacity?: number;
}) {
  const n = iso(x, y - d / 2), e = iso(x + w / 2, y), s = iso(x, y + d / 2), wst = iso(x - w / 2, y);
  return (
    <g className={className} opacity={opacity}>
      <polygon points={poly([wst, s, up(s, h), up(wst, h)])} fill={l} stroke={stroke} strokeWidth="0.7" />
      <polygon points={poly([s, e, up(e, h), up(s, h)])} fill={r} stroke={stroke} strokeWidth="0.7" />
      <polygon points={poly([up(n, h), up(e, h), up(s, h), up(wst, h)])} fill={top} stroke={stroke} strokeWidth="0.7" />
    </g>
  );
}

function Room({ x0, y0, x1, y1, label, onClick, highlight, door }: {
  x0: number; y0: number; x1: number; y1: number; label: string;
  onClick?: () => void; highlight?: boolean; door?: [number, number];
}) {
  const cTL = iso(x0, y0), cTR = iso(x1, y0), cBR = iso(x1, y1), cBL = iso(x0, y1);
  const H = 30;
  const glassEdge = (a: Pt3, b: Pt3, gap?: [number, number]) => {
    if (!gap) return <polygon points={poly([a, b, up(b, H), up(a, H)])} fill={P.glass} stroke={highlight ? P.glassHi : P.glass} strokeWidth="0.7" />;
    const g0 = lerp(a, b, gap[0]), g1 = lerp(a, b, gap[1]);
    return (
      <g>
        <polygon points={poly([a, g0, up(g0, H), up(a, H)])} fill={P.glass} stroke={highlight ? P.glassHi : P.glass} strokeWidth="0.7" />
        <polygon points={poly([g1, b, up(b, H), up(g1, H)])} fill={P.glass} stroke={highlight ? P.glassHi : P.glass} strokeWidth="0.7" />
      </g>
    );
  };
  const signW = Math.max(58, label.length * 5.4 + 12);
  const sp = iso(x0 + 1.6, y0 + 1.6);
  return (
    <g>
      {/* floor platform */}
      <polygon points={poly([cTL, cTR, cBR, cBL])} fill="rgba(255,246,228,0.055)" stroke={highlight ? "rgba(255,220,150,0.45)" : "rgba(255,235,200,0.18)"} strokeWidth={highlight ? 1.4 : 0.9} />
      {/* front lips */}
      <polygon points={poly([cBL, cBR, [cBR[0], cBR[1] + 4], [cBL[0], cBL[1] + 4]])} fill="rgba(46,30,16,0.5)" />
      <polygon points={poly([cBR, cTR, [cTR[0], cTR[1] + 4], [cBR[0], cBR[1] + 4]])} fill="rgba(46,30,16,0.4)" />
      {/* glass partitions on the back edges */}
      {glassEdge(cTL, cTR)}
      {glassEdge(cTL, cBL, door)}
      <line x1={cTL[0]} y1={cTL[1] - H} x2={cTR[0]} y2={cTR[1] - H} stroke="rgba(255,255,255,0.35)" strokeWidth="0.8" />
      <line x1={cTL[0]} y1={cTL[1] - H} x2={cBL[0]} y2={cBL[1] - H} stroke="rgba(255,255,255,0.35)" strokeWidth="0.8" />
      {/* standing sign */}
      <g transform={`translate(${sp[0] - signW / 2} ${sp[1] - 30})`}>
        <rect width={signW} height="13" rx="3" fill={P.sign} opacity={highlight ? 1 : 0.94} stroke={P.woodDark} strokeWidth="0.7" />
        <text x={signW / 2} y="9.4" textAnchor="middle" fontSize="7.2" fontWeight="800" fill={P.signTxt} letterSpacing="0.5" style={{ fontFamily: "var(--font-geist-mono), monospace" }}>{label}</text>
      </g>
    </g>
  );
}

function DeskUnit({ x, y, wide = false }: { x: number; y: number; wide?: boolean }) {
  const w = wide ? 8.4 : 6.6;
  return (
    <g>
      {/* chair (visible when the employee is away) */}
      <IsoBox x={x - 1.4} y={y - 1.4} w={2.6} d={2.2} h={11} top="#454052" l="#312d3b" r="#3a3546" />
      {/* desk body — sits in front (camera side) of the avatar */}
      <IsoBox x={x + 2.1} y={y + 2.1} w={w} d={3.4} h={10} top={P.deskTop} l={P.wood} r={P.woodDark} stroke={P.woodDark} />
      {/* monitor */}
      <IsoBox x={x + 1.2} y={y + 0.7} w={3} d={0.7} h={9} top="#111827" l="#1f2937" r={P.screen} className="ov-screen" />
      {/* notebook + mug */}
      <polygon points={poly([iso(x + 3.6, y + 2.6), iso(x + 5, y + 2.6), iso(x + 5, y + 3.4), iso(x + 3.6, y + 3.4)])} fill="#f1e7d4" opacity="0.9" />
      <circle cx={iso(x + 1.2, y + 3.6)[0]} cy={iso(x + 1.2, y + 3.6)[1] - 11} r="1.6" fill="#e7e0d2" />
    </g>
  );
}

function PlantSprite({ x, y, s = 1 }: { x: number; y: number; s?: number }) {
  const [px, py] = iso(x, y);
  return (
    <g transform={`translate(${px} ${py}) scale(${s})`}>
      <IsoBox x={x} y={y} w={1.7} d={1.7} h={4.5} top={P.pot} l="#8a4f33" r="#7c4830" stroke="#5f3a25" />
      <g className="ov-plant" style={{ transformOrigin: `${px}px ${py - 6}px` }}>
        <ellipse cx="0" cy="-9" rx="4.4" ry="6.6" fill={P.plant} />
        <ellipse cx="-3.6" cy="-7" rx="3.1" ry="4.6" fill={P.plantAlt} />
        <ellipse cx="3.6" cy="-7.2" rx="3.1" ry="4.6" fill={P.plantAlt} />
        <ellipse cx="0" cy="-12" rx="2.6" ry="4" fill="#46a874" />
      </g>
    </g>
  );
}

function Bookshelf({ x, y }: { x: number; y: number }) {
  const books = ["#b45309", "#166534", "#1d4ed8", "#991b1b", "#a16207"];
  return (
    <g>
      <IsoBox x={x} y={y} w={4} d={2.1} h={24} top={P.woodDark} l="#4a3421" r="#543823" stroke="#3d2c1a" />
      {books.map((c, i) => (
        <IsoBox key={i} x={x - 1.6 + i * 0.8} y={y - 0.4} w={0.55} d={1.4} h={i === 2 ? 5 : 7.5} top={c} l={c} r={c} opacity={0.92} />
      ))}
      {books.slice(0, 3).map((c, i) => (
        <IsoBox key={`b${i}`} x={x - 1.5 + i * 0.85} y={y + 0.35} w={0.55} d={1.2} h={6.5} top={c} l={c} r={c} opacity={0.85} />
      ))}
    </g>
  );
}

/* ────────────────────────── walls & fixtures ────────────────────────── */

function Walls() {
  const n0 = iso(0, 0), n1 = iso(100, 0); // north wall edge
  const w0 = iso(0, 0), w1 = iso(0, 100); // west wall edge
  const H = 58;
  const shaftDir: Pt3 = [-78, 40]; // window light direction onto the floor
  return (
    <g>
      {/* wall bodies */}
      <polygon points={poly([n0, n1, up(n1, H), up(n0, H)])} fill={P.wallN} />
      <polygon points={poly([w1, w0, up(w0, H), up(w1, H)])} fill={P.wallW} />
      {/* wainscot + top trim */}
      {[
        { a: n0, b: n1 },
        { a: w1, b: w0 },
      ].map(({ a, b }, i) => (
        <g key={i}>
          <polygon points={poly([lerp(a, b, 0), lerp(a, b, 1), up(lerp(a, b, 1), 16), up(lerp(a, b, 0), 16)])} fill={P.wainscot} opacity="0.8" />
          <line x1={a[0]} y1={a[1] - H} x2={b[0]} y2={b[1] - H} stroke={P.wallTop} strokeWidth="3.4" />
        </g>
      ))}
      {/* windows on the north wall */}
      {[[0.06, 0.145], [0.175, 0.26], [0.545, 0.63], [0.665, 0.75]].map(([t0, t1], i) => {
        const a = lerp(n0, n1, t0), b = lerp(n0, n1, t1);
        return (
          <g key={i}>
            <polygon points={poly([up(a, 46), up(b, 46), up(b, 14), up(a, 14)])} fill="url(#winGrad)" stroke="#2c2620" strokeWidth="1.6" />
            <line x1={lerp(a, b, 0.5)[0]} y1={lerp(a, b, 0.5)[1] - 46} x2={lerp(a, b, 0.5)[0]} y2={lerp(a, b, 0.5)[1] - 14} stroke="#2c2620" strokeWidth="1.2" />
            {/* light shaft onto the floor */}
            <polygon points={poly([up(a, 14), up(b, 14), [b[0] + shaftDir[0], b[1] + shaftDir[1]], [a[0] + shaftDir[0], a[1] + shaftDir[1]]])} fill="url(#shaftGrad)" />
          </g>
        );
      })}
    </g>
  );
}

function WallClock() {
  // Time only after mount: SSR renders a fixed 12:00 face so server and
  // client markup match exactly (a live clock in initial state is a
  // guaranteed hydration attribute mismatch).
  const [now, setNow] = React.useState<Date | null>(null);
  React.useEffect(() => {
    queueMicrotask(() => setNow(new Date()));
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  // IST wall-clock angles. NB: never re-parse a formatted time string with
  // new Date("HH:MM:SS") — that is engine-dependent and yields NaN in
  // Chromium (which produced "rotate(NaN)" SVG errors). Use formatToParts.
  const parts = now
    ? new Intl.DateTimeFormat("en-GB", {
        timeZone: "Asia/Kolkata", hour: "numeric", minute: "numeric", second: "numeric", hour12: false,
      }).formatToParts(now)
    : [];
  const part = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  const h = (part("hour") % 12) * 30 + part("minute") * 0.5;
  const m = part("minute") * 6;
  const s = part("second") * 6;
  const c = lerp(iso(0, 0), iso(100, 0), 0.025);
  return (
    <g transform={`translate(${c[0]} ${c[1] - 46})`}>
      <circle r="15" fill="#f5ead2" stroke={P.woodDark} strokeWidth="1.8" />
      <line x1="0" y1="0" x2="0" y2="-7.2" stroke="#4a3b2f" strokeWidth="1.6" strokeLinecap="round" transform={`rotate(${h})`} />
      <line x1="0" y1="0" x2="0" y2="-10.4" stroke="#4a3b2f" strokeWidth="1.1" strokeLinecap="round" transform={`rotate(${m})`} />
      <line x1="0" y1="1.8" x2="0" y2="-11.6" stroke="#b45309" strokeWidth="0.6" strokeLinecap="round" className="ov-clock-hand" transform={`rotate(${s})`} />
      <circle r="1.1" fill="#4a3b2f" />
    </g>
  );
}

function NoticeboardWall({ onClick }: { onClick: () => void }) {
  const n0 = iso(0, 0), n1 = iso(100, 0);
  const a = lerp(n0, n1, 0.3), b = lerp(n0, n1, 0.5);
  return (
    <g className="ov-hotspot" onClick={onClick}>
      <polygon points={poly([up(a, 52), up(b, 52), up(b, 16), up(a, 16)])} fill="#6d4c33" stroke="#4a3b2f" strokeWidth="1.6" />
      <polygon points={poly([up(lerp(a, b, 0.03), 49), up(lerp(a, b, 0.97), 49), up(lerp(a, b, 0.97), 19), up(lerp(a, b, 0.03), 19)])} fill="#8a6440" />
      {/* pinned notes */}
      {[[0.12, 40, "#fde68a", -3], [0.38, 42, "#bbf7d0", 2], [0.64, 40, "#fecaca", -2], [0.22, 28, "#bfdbfe", 1.5], [0.55, 29, "#f5ead2", -1.5]].map(([t, z, c, rot], i) => {
        const p = lerp(a, b, t as number);
        return <rect key={i} x="-6.4" y="-8" width="12.8" height="16" rx="0.8" fill={c as string} transform={`translate(${p[0]} ${p[1] - (z as number)}) rotate(${rot})`} />;
      })}
      {[[0.12, 41], [0.38, 43], [0.64, 41], [0.22, 29], [0.55, 30]].map(([t, z], i) => {
        const p = lerp(a, b, t as number);
        return <circle key={i} cx={p[0]} cy={p[1] - (z as number)} r="1.3" fill={["#b45309", "#166534", "#991b1b", "#1d4ed8", "#4a3b2f"][i]} />;
      })}
      <text x={lerp(a, b, 0.4)[0]} y={a[1] - 4} textAnchor="middle" fontSize="7.5" fontWeight="800" fill="rgba(255,240,215,0.9)" letterSpacing="1.1">NOTICEBOARD</text>
    </g>
  );
}

function MarketScreen({ ticker }: { ticker: Array<{ symbol: string; value: number; changePct: number; ts: string; source: string }> }) {
  const n0 = iso(0, 0), n1 = iso(100, 0);
  const a = lerp(n0, n1, 0.77), b = lerp(n0, n1, 0.965);
  const mid = lerp(a, b, 0.5);
  const label = ticker[0]?.source === "MOCK" ? "SIMULATED" : ticker[0]?.source === "YAHOO" ? "UNOFFICIAL" : "MARKET DATA";
  return (
    <g>
      <polygon points={poly([up(a, 56), up(b, 56), up(b, 12), up(a, 12)])} fill="#10151d" stroke="#374151" strokeWidth="1.2" />
      <polygon points={poly([up(lerp(a, b, 0.025), 53), up(lerp(a, b, 0.975), 53), up(lerp(a, b, 0.975), 15), up(lerp(a, b, 0.025), 15)])} fill="#0b1220" className="ov-screen" />
      <text x={mid[0]} y={a[1] - 44} textAnchor="middle" fontSize="9" fontWeight="800" fill={P.screenGlow} letterSpacing="1.4" style={{ fontFamily: "var(--font-geist-mono), monospace" }}>MARKET SCREEN</text>
      {ticker.slice(0, 3).map((t, i) => (
        <text key={t.symbol} x={mid[0]} y={a[1] - 31 + i * 11.5} textAnchor="middle" fontSize="9.4" fontWeight="700" fill={t.changePct >= 0 ? "#4ade80" : "#f87171"} style={{ fontFamily: "var(--font-geist-mono), monospace" }}>
          {t.symbol}  {t.value.toLocaleString("en-IN")}  {t.changePct >= 0 ? "+" : ""}{t.changePct.toFixed(2)}%
        </text>
      ))}
      <text x={mid[0]} y={a[1] - 15.5} textAnchor="middle" fontSize="6.4" fontWeight="700" fill="#f59e0b" letterSpacing="1" style={{ fontFamily: "var(--font-geist-mono), monospace" }}>{label} · LABELLED</text>
    </g>
  );
}

function ReceptionSign() {
  const w0 = iso(0, 0), w1 = iso(0, 100);
  const mid = lerp(w0, w1, 0.085);
  return (
    <g transform={`translate(${mid[0]} ${mid[1] - 46})`}>
      <text textAnchor="middle" fontSize="17" fontWeight="800" fill="#f5ead2" style={{ fontFamily: "var(--font-geist-mono), monospace" }}>α</text>
      <text y="11" textAnchor="middle" fontSize="6.2" fontWeight="800" fill="rgba(255,240,215,0.9)" letterSpacing="1" style={{ fontFamily: "var(--font-geist-mono), monospace" }}>PROJECT ALPHA</text>
    </g>
  );
}

/* ────────────────────────── scene ────────────────────────── */

export function OfficeScene({
  agents, activeMeeting, ticker, typing, stale, onAgentPick, onRoomPick,
}: {
  agents: AgentView[];
  activeMeeting: any | null;
  ticker: Array<{ symbol: string; value: number; changePct: number; ts: string; source: string }>;
  typing: Array<{ role: string; sessionId: string | null; since: string }>;
  stale: boolean;
  onAgentPick: (role: string) => void;
  onRoomPick: (room: string) => void;
}) {
  const reduce = useReducedMotion();
  const wrapRef = React.useRef<HTMLDivElement>(null);
  const [cam, setCam] = React.useState({ x: 0, y: 0, s: 1 });
  const [smooth, setSmooth] = React.useState(true);
  const [hovered, setHovered] = React.useState<string | null>(null);

  /* ── camera ── */
  const fit = React.useCallback(() => {
    const el = wrapRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    let s = Math.min(r.width / SCENE_W, r.height / SCENE_H);
    // narrow screens: keep the office readable — focus the centre instead of
    // shrinking the whole floor to illegibility; the owner can pan/zoom freely.
    if (r.width < 640) s = Math.max(s, 0.62);
    setCam({ s, x: (r.width - SCENE_W * s) / 2, y: (r.height - SCENE_H * s) / 2 });
  }, []);

  React.useEffect(() => {
    fit();
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [fit]);

  const zoomAt = React.useCallback((cx: number, cy: number, factor: number) => {
    setCam((c) => {
      const s = Math.min(3, Math.max(0.42, c.s * factor));
      const k = s / c.s;
      return { s, x: cx - (cx - c.x) * k, y: cy - (cy - c.y) * k };
    });
  }, []);

  // non-passive wheel zoom
  React.useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      setSmooth(false);
      zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * 0.0013));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [zoomAt]);

  // pointer pan + pinch
  const pointers = React.useRef(new Map<number, { x: number; y: number }>());
  const pinchDist = React.useRef<number | null>(null);
  const onPointerDown = (e: React.PointerEvent) => {
    (e.target as Element).setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinchDist.current = Math.hypot(a.x - b.x, a.y - b.y);
    }
    setSmooth(false);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId)) return;
    const prev = pointers.current.get(e.pointerId)!;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2 && pinchDist.current != null) {
      const [a, b] = [...pointers.current.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const el = wrapRef.current!;
      const r = el.getBoundingClientRect();
      zoomAt((a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top, d / pinchDist.current);
      pinchDist.current = d;
      return;
    }
    setCam((c) => ({ ...c, x: c.x + (e.clientX - prev.x), y: c.y + (e.clientY - prev.y) }));
  };
  const onPointerUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinchDist.current = null;
  };

  const focusAt = React.useCallback((p: Pt, s: number) => {
    const el = wrapRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const [sx, sy] = iso(p.x, p.y);
    setSmooth(true);
    setCam({ s, x: r.width / 2 - sx * s, y: r.height / 2 - sy * s });
  }, []);

  const focusZone = (key: string) => {
    const z = FOCUS_ZONES[key];
    if (z) focusAt(z.at, z.s);
  };

  /* ── ambient coffee strolls (idle employees only — purely visual) ── */
  const [strolls, setStrolls] = React.useState<Record<string, { until: number; spot: Pt }>>({});
  const idleSince = React.useRef<Record<string, number>>({});
  const typingRoles = React.useMemo(() => new Set(typing.map((t) => t.role)), [typing]);

  React.useEffect(() => {
    for (const a of agents) {
      if (a.state === "IDLE" && a.meetingSeat == null) {
        if (!idleSince.current[a.role]) idleSince.current[a.role] = Date.now();
      } else delete idleSince.current[a.role];
    }
  }, [agents]);

  React.useEffect(() => {
    if (reduce) return;
    const t = setInterval(() => {
      setStrolls((prev) => {
        const next: Record<string, { until: number; spot: Pt }> = {};
        for (const [role, s] of Object.entries(prev)) if (s.until > Date.now()) next[role] = s;
        const active = Object.keys(next).length;
        if (active >= 2 || Math.random() > 0.35) return next;
        const candidates = agents.filter((a) =>
          a.state === "IDLE" && a.meetingSeat == null && !typingRoles.has(a.role) &&
          idleSince.current[a.role] && Date.now() - idleSince.current[a.role] > 200_000 && !next[a.role]);
        if (!candidates.length) return next;
        const pick = candidates[Math.floor(Math.random() * candidates.length)];
        const spot = COFFEE_SPOTS[Math.floor(Math.random() * COFFEE_SPOTS.length)];
        next[pick.role] = { until: Date.now() + 22_000 + Math.random() * 16_000, spot: { x: spot.x, y: spot.y } };
        return next;
      });
    }, 24_000);
    return () => clearInterval(t);
  }, [agents, typingRoles, reduce]);

  /* ── avatar targets (real backend state → floor position) ── */
  const nonCeoParticipants = React.useMemo(
    () => (activeMeeting?.participants ?? []).filter((r: string) => r !== "MASTER_MANAGER"),
    [activeMeeting],
  );
  const targetFor = (a: AgentView): AvatarTarget | null => {
    if (a.meetingSeat != null) {
      if (a.role === "MASTER_MANAGER") return { pt: CONFERENCE_SEATS[6], key: "conf:head", pose: "sit" };
      const idx = nonCeoParticipants.indexOf(a.role);
      if (idx >= 0 && idx < 6) return { pt: CONFERENCE_SEATS[idx], key: `conf:${idx}`, pose: "sit" };
      const o = Math.min(Math.max(idx - 6, 0), CONFERENCE_OVERFLOW.length - 1);
      return { pt: CONFERENCE_OVERFLOW[idx >= 0 ? o : 0], key: `confO:${idx}`, pose: "stand" };
    }
    const st = strolls[a.role];
    if (st && a.state === "IDLE") return { pt: st.spot, key: `coffee:${a.role}:${st.spot.x},${st.spot.y}`, pose: "stand" };
    const e = ROSTER_BY_ROLE[a.role];
    // annex agents (no isometric desk) are never placed on the floor —
    // they are rendered in Department HQ / Agent Directory instead
    if (!e?.desk) return null;
    return { pt: { x: e.desk.x, y: e.desk.y }, key: "desk", pose: "sit" };
  };

  const speakerRole: string | null = activeMeeting?.speakerRole ?? null;
  const speakers = React.useMemo(
    () => agents
      .filter((a) => a.lastMessage)
      .sort((a, b) => (a.lastMessage!.ts < b.lastMessage!.ts ? 1 : -1))
      .slice(0, 2)
      .map((a) => a.role),
    [agents],
  );

  /* furniture render list (depth-sorted) */
  const furniture = React.useMemo(() => {
    const items: Array<{ key: string; z: number; node: React.ReactNode }> = [];
    for (const r of ROSTER) {
      if (r.role === "MASTER_MANAGER") continue;
      if (!r.desk) continue; // annex — no floor furniture
      items.push({ key: r.role, z: r.desk.x + r.desk.y, node: <DeskUnit key={r.role} x={r.desk.x} y={r.desk.y} /> });
    }
    items.push({ key: "ceo-desk", z: 113, node: <DeskUnit key="ceo" x={86.5} y={27} wide /> });
    return items.sort((a, b) => a.z - b.z);
  }, []);

  return (
    <div
      ref={wrapRef}
      className="relative w-full select-none overflow-hidden rounded-xl border border-border/60 bg-[#16110c] shadow-2xl"
      style={{ height: "clamp(380px, 58vh, 640px)", touchAction: "none", cursor: "grab" }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      {/* vignette */}
      <div className="pointer-events-none absolute inset-0 z-30 rounded-xl" style={{ boxShadow: "inset 0 0 90px 20px rgba(8,5,2,0.55)" }} />

      {/* camera-transformed content */}
      <div
        className="absolute left-0 top-0"
        style={{
          width: SCENE_W, height: SCENE_H,
          transform: `translate(${cam.x}px, ${cam.y}px) scale(${cam.s})`,
          transformOrigin: "0 0",
          transition: smooth && !reduce ? "transform 0.65s cubic-bezier(0.22, 0.61, 0.36, 1)" : "none",
        }}
      >
        <svg viewBox={`0 0 ${SCENE_W} ${SCENE_H}`} width={SCENE_W} height={SCENE_H} className="absolute left-0 top-0">
          <defs>
            <linearGradient id="winGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#cfe8ff" stopOpacity="0.95" />
              <stop offset="100%" stopColor="#ffe9c4" stopOpacity="0.8" />
            </linearGradient>
            <linearGradient id="shaftGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#ffe9c4" stopOpacity="0.10" />
              <stop offset="100%" stopColor="#ffe9c4" stopOpacity="0" />
            </linearGradient>
            <radialGradient id="floorGlow" cx="50%" cy="42%" r="65%">
              <stop offset="0%" stopColor="rgba(255,226,180,0.16)" />
              <stop offset="100%" stopColor="rgba(255,226,180,0)" />
            </radialGradient>
            <radialGradient id="lampGrad" cx="50%" cy="0%" r="90%">
              <stop offset="0%" stopColor="rgba(255,220,150,0.20)" />
              <stop offset="100%" stopColor="rgba(255,220,150,0)" />
            </radialGradient>
          </defs>

          {/* floor diamond */}
          <polygon points={poly([iso(0, 0), iso(100, 0), iso(100, 100), iso(0, 100)])} fill={P.floor} />
          {Array.from({ length: 9 }, (_, i) => (
            <line key={`px${i}`} x1={iso((i + 1) * 10, 0)[0]} y1={iso((i + 1) * 10, 0)[1]} x2={iso((i + 1) * 10, 100)[0]} y2={iso((i + 1) * 10, 100)[1]} stroke={P.plank} strokeWidth="1.4" />
          ))}
          {Array.from({ length: 9 }, (_, i) => (
            <line key={`py${i}`} x1={iso(0, (i + 1) * 10)[0]} y1={iso(0, (i + 1) * 10)[1]} x2={iso(100, (i + 1) * 10)[0]} y2={iso(100, (i + 1) * 10)[1]} stroke={P.plank} strokeWidth="1.4" />
          ))}
          <polygon points={poly([iso(0, 0), iso(100, 0), iso(100, 100), iso(0, 100)])} fill="url(#floorGlow)" />

          {/* walls + fixtures */}
          <Walls />
          <WallClock />
          <NoticeboardWall onClick={() => onRoomPick("NOTICEBOARD")} />
          <MarketScreen ticker={ticker} />
          <ReceptionSign />

          {/* committee rug */}
          <g className="ov-hotspot" onClick={() => onRoomPick("COMMITTEE_FLOOR")}>
            <ellipse cx={iso(54, 61)[0]} cy={iso(54, 61)[1]} rx="92" ry="46" fill={P.rug} />
            <ellipse cx={iso(54, 61)[0]} cy={iso(54, 61)[1]} rx="82" ry="41" fill="none" stroke="rgba(255,220,180,0.22)" strokeWidth="1.2" strokeDasharray="5 4" />
          </g>

          {/* rooms */}
          <Room x0={1.8} y0={12} x1={24.3} y1={40} label="MARKET INTELLIGENCE" highlight={hovered === "MARKET_INTELLIGENCE"} onClick={() => onRoomPick("MARKET_INTELLIGENCE")} />
          <Room x0={1.8} y0={42} x1={24.3} y1={70} label="RESEARCH DESKS" highlight={hovered === "TECH_RESEARCH"} onClick={() => onRoomPick("TECH_RESEARCH")} />
          <Room x0={1.8} y0={72} x1={24.3} y1={97} label="F&O RESEARCH" highlight={hovered === "FNO_RESEARCH"} onClick={() => onRoomPick("FNO_RESEARCH")} />
          <Room x0={26.5} y0={12} x1={46} y1={42} label="QUANT RESEARCH" highlight={hovered === "QUANT_RESEARCH"} onClick={() => onRoomPick("QUANT_RESEARCH")} />
          <Room x0={26.5} y0={72} x1={42.5} y1={97} label="RISK MGMT" highlight={hovered === "RISK_MGMT"} onClick={() => onRoomPick("RISK_MGMT")} />
          <Room x0={70} y0={8.5} x1={98} y1={33.5} label="CEO OFFICE" highlight={hovered === "CEO" || agents.find((a) => a.role === "MASTER_MANAGER")?.state === "CHAIRING"} door={[0.42, 0.58]} onClick={() => onRoomPick("CEO")} />
          <Room x0={90.5} y0={38} x1={99.5} y1={88} label="SKILLS LAB" highlight={hovered === "SKILLS_LAB" || agents.some((a) => a.dept === "SKILLS_LAB" && (a.state === "RESEARCHING_SKILLS" || a.state === "TRAINING"))} door={[0.3, 0.55]} onClick={() => onRoomPick("SKILLS_LAB")} />
          <Room x0={62} y0={38} x1={90} y1={74} label={activeMeeting ? "CONFERENCE — LIVE" : "CONFERENCE ROOM"} highlight={hovered === "CONFERENCE" || !!activeMeeting} door={[0.35, 0.6]} onClick={() => onRoomPick("CONFERENCE")} />

          {/* conference table + chairs + screen */}
          <IsoBox x={74} y={58} w={22} d={11} h={11} top={P.woodHi} l={P.wood} r={P.woodDark} stroke={P.woodDark} />
          <ellipse cx={iso(74, 58)[0]} cy={iso(74, 58)[1] - 13} rx="52" ry="15" fill="rgba(255,255,255,0.10)" />
          {CONFERENCE_SEATS.map((s, i) => (
            <IsoBox key={i} x={s.x + (i === 6 ? 1.6 : 0)} y={s.y + (i < 3 ? -1.6 : i < 6 ? 1.6 : 0)} w={2.4} d={2.2} h={10} top="#454052" l="#312d3b" r="#3a3546" />
          ))}
          <g transform={`translate(${iso(74, 40.5)[0] - 55} ${iso(74, 40.5)[1] - 42})`}>
            <rect width="110" height="34" rx="3" fill="#10151d" stroke="#374151" strokeWidth="1" />
            <rect x="3" y="3" width="104" height="28" rx="2" fill={activeMeeting ? P.screen : "#16202e"} opacity={activeMeeting ? 0.55 : 0.9} className="ov-screen" />
            <text x="55" y="15" textAnchor="middle" fontSize="8" fontWeight="800" fill={P.screenGlow} letterSpacing="1.2" style={{ fontFamily: "var(--font-geist-mono), monospace" }}>
              {activeMeeting ? "MEETING · LIVE" : "MEETING ROOM"}
            </text>
            <text x="55" y="26" textAnchor="middle" fontSize="6.4" fill="rgba(230,240,255,0.75)" style={{ fontFamily: "var(--font-geist-mono), monospace" }}>
              {activeMeeting ? `${ROSTER_BY_ROLE[speakerRole ?? ""]?.name ?? "…"} speaking` : "idle until the CEO convenes"}
            </text>
          </g>

          {/* reception */}
          <g className="ov-hotspot" onClick={() => onRoomPick("RECEPTION")}>
            <IsoBox x={6.5} y={5.9} w={8} d={2.6} h={12} top={P.deskTop} l={P.wood} r={P.woodDark} stroke={P.woodDark} />
            <g transform={`translate(${iso(8.5, 4.6)[0] - 34} ${iso(8.5, 4.6)[1] - 18})`}>
              <rect width="68" height="12" rx="3" fill={P.sign} opacity="0.94" stroke={P.woodDark} strokeWidth="0.7" />
              <text x="34" y="8.7" textAnchor="middle" fontSize="7" fontWeight="800" fill={P.signTxt} letterSpacing="0.8" style={{ fontFamily: "var(--font-geist-mono), monospace" }}>RECEPTION</text>
            </g>
          </g>

          {/* coffee lounge */}
          <g className="ov-hotspot" onClick={() => onRoomPick("COFFEE")}>
            <IsoBox x={90} y={80.5} w={2.6} d={2.4} h={20} top={P.metal} l="#1f2937" r="#263243" stroke="#111827" />
            <rect x={iso(90, 80.5)[0] - 3} y={iso(90, 80.5)[1] - 22} width="6" height="4" rx="1" fill={P.coffee} className="ov-screen" />
            <g className="ov-steam" style={{ transformOrigin: `${iso(90, 80.5)[0]}px ${iso(90, 80.5)[1] - 24}px` }}>
              <path d={`M${iso(90, 80.5)[0] - 1} ${iso(90, 80.5)[1] - 24} q3 -5 0 -9 q-3 -4 1 -8`} stroke="rgba(255,255,255,0.4)" strokeWidth="1.2" fill="none" />
            </g>
            <ellipse cx={iso(80, 88)[0]} cy={iso(80, 88)[1] - 7} rx="17" ry="8" fill={P.wood} stroke={P.woodDark} strokeWidth="1" />
            <ellipse cx={iso(80, 88)[0]} cy={iso(80, 88)[1] - 8.5} rx="14" ry="6" fill={P.woodHi} opacity="0.6" />
            <rect x={iso(80, 88)[0] - 2} y={iso(80, 88)[1] - 7} width="4" height="7" fill={P.woodDark} />
            <ellipse cx={iso(79, 87.4)[0]} cy={iso(79, 87.4)[1] - 9} rx="2.4" ry="1.2" fill="#f5ead2" />
            <ellipse cx={iso(81, 88.6)[0]} cy={iso(81, 88.6)[1] - 9} rx="2.4" ry="1.2" fill="#f5ead2" />
            <IsoBox x={78} y={93.5} w={8} d={2.4} h={6} top="#5d5648" l="#463f35" r="#524b40" stroke="#332e27" />
            <IsoBox x={78} y={94.9} w={8} d={0.9} h={10} top="#6a6252" l="#504a3d" r="#5c5546" />
            <g transform={`translate(${iso(80, 78.5)[0] - 38} ${iso(80, 78.5)[1] - 24})`}>
              <rect width="76" height="12" rx="3" fill={P.sign} opacity="0.94" stroke={P.woodDark} strokeWidth="0.7" />
              <text x="38" y="8.7" textAnchor="middle" fontSize="7" fontWeight="800" fill={P.signTxt} letterSpacing="0.8" style={{ fontFamily: "var(--font-geist-mono), monospace" }}>COFFEE LOUNGE</text>
            </g>
          </g>

          {/* bookshelves + plants */}
          <Bookshelf x={48.5} y={16} />
          <Bookshelf x={53.8} y={16} />
          <PlantSprite x={26} y={47} />
          <PlantSprite x={60.5} y={35} s={1.25} />
          <PlantSprite x={91} y={35} s={0.9} />
          <PlantSprite x={28} y={10} s={0.8} />

          {/* employee desks (depth-sorted, under the avatar layer) */}
          {furniture.map((f) => (
            <g key={f.key} onMouseEnter={() => setHovered(null)}>{f.node}</g>
          ))}

          {/* ambient lamplight */}
          <ellipse cx="500" cy="70" rx="430" ry="90" fill="url(#lampGrad)" />
          <ellipse cx={iso(74, 58)[0]} cy={iso(74, 58)[1] - 40} rx="130" ry="46" fill="url(#lampGrad)" opacity="0.6" />

          {/* room hover hotspots (transparent, above furniture) */}
          {([
            ["MARKET_INTELLIGENCE", 1.8, 12, 24.3, 40],
            ["TECH_RESEARCH", 1.8, 42, 24.3, 70],
            ["FNO_RESEARCH", 1.8, 72, 24.3, 97],
            ["QUANT_RESEARCH", 26.5, 12, 46, 42],
            ["RISK_MGMT", 26.5, 72, 42.5, 97],
            ["CONFERENCE", 62, 38, 90, 74],
            ["CEO", 70, 8.5, 98, 33.5],
            ["COFFEE", 74, 77, 97, 97],
          ] as const).map(([key, x0, y0, x1, y1]) => (
            <polygon
              key={key}
              points={poly([iso(x0, y0), iso(x1, y0), iso(x1, y1), iso(x0, y1)])}
              fill="transparent"
              className="ov-hotspot"
              onMouseEnter={() => setHovered(key)}
              onMouseLeave={() => setHovered((h) => (h === key ? null : h))}
              onClick={() => onRoomPick(key)}
            />
          ))}
        </svg>

        {/* live avatars — real states, real positions, waypoint walking.
            Annex agents appear only while attending a live meeting on the floor. */}
        {agents.map((a) => {
          const entry = ROSTER_BY_ROLE[a.role];
          if (!entry || (!entry.desk && a.meetingSeat == null)) return null;
          const target = targetFor(a);
          if (!target) return null;
          return (
            <AgentAvatar
              key={a.role}
              entry={entry}
              agent={a}
              target={target}
              typing={typingRoles.has(a.role)}
              speaker={speakerRole === a.role}
              stale={stale}
              strolling={!!strolls[a.role] && a.state === "IDLE"}
              onPick={(role) => { onAgentPick(role); focusAt(target.pt, Math.max(cam.s, 1.5)); }}
              allowBubble={speakers.includes(a.role) || speakerRole === a.role}
            />
          );
        })}
      </div>

      {/* ── camera controls overlay ── */}
      <div className="absolute right-2.5 top-2.5 z-40 flex flex-col items-end gap-1.5">
        <div className="flex overflow-hidden rounded-lg border border-border/70 bg-card/85 backdrop-blur">
          <button aria-label="Zoom out" className="h-9 w-9 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground" onClick={() => { setSmooth(true); zoomAt(0.5 * (wrapRef.current?.clientWidth ?? 0), 0.5 * (wrapRef.current?.clientHeight ?? 0), 0.82); }}><Minus className="mx-auto h-3.5 w-3.5" /></button>
          <button aria-label="Zoom in" className="h-9 w-9 border-x border-border/70 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground" onClick={() => { setSmooth(true); zoomAt(0.5 * (wrapRef.current?.clientWidth ?? 0), 0.5 * (wrapRef.current?.clientHeight ?? 0), 1.22); }}><Plus className="mx-auto h-3.5 w-3.5" /></button>
          <button aria-label="Fit whole office" className="h-9 w-9 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground" onClick={() => { setSmooth(true); fit(); }}><Maximize className="mx-auto h-3.5 w-3.5" /></button>
        </div>
        <div className="hidden flex-wrap justify-end gap-1 sm:flex">
          {([
            ["ceo", "CEO", Crown],
            ["meeting", "Meeting", Users],
            ["coffee", "Lounge", Coffee],
            ["board", "Board", ClipboardList],
          ] as const).map(([key, label, Icon]) => (
            <button key={key} onClick={() => focusZone(key)}
              className="flex items-center gap-1 rounded-full border border-border/70 bg-card/85 px-2 py-1 text-[10px] font-medium text-muted-foreground backdrop-blur transition-colors hover:border-primary/40 hover:text-foreground">
              <Icon className="h-3 w-3" /> {label}
            </button>
          ))}
        </div>
      </div>

      {/* status chips */}
      <div className="absolute left-2.5 top-2.5 z-40 flex flex-wrap gap-1.5">
        <span className={cn(
          "flex items-center gap-1.5 rounded-full border px-2 py-1 text-[9px] font-bold uppercase tracking-widest backdrop-blur",
          stale ? "border-amber-500/50 bg-amber-500/15 text-amber-500" : "border-emerald-500/40 bg-emerald-500/10 text-emerald-400",
        )}>
          <span className="relative flex h-1.5 w-1.5">
            <span className={cn("absolute h-full w-full rounded-full opacity-70", stale ? "bg-amber-400" : "animate-alpha-ping bg-emerald-400")} />
            <span className={cn("relative h-1.5 w-1.5 rounded-full", stale ? "bg-amber-400" : "bg-emerald-400")} />
          </span>
          {stale ? "reconnecting" : "office live"}
        </span>
        {activeMeeting && (
          <motion.span initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }}
            className="flex items-center gap-1 rounded-full border border-cyan-500/40 bg-cyan-500/10 px-2 py-1 text-[9px] font-bold uppercase tracking-widest text-cyan-300 backdrop-blur">
            meeting in progress
          </motion.span>
        )}
      </div>

      <p className="pointer-events-none absolute bottom-2 left-2.5 z-40 hidden text-[9px] text-muted-foreground/70 sm:block">
        drag to pan · scroll to zoom · click an employee or a room sign
      </p>
    </div>
  );
}
