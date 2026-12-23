"use client";

import * as React from "react";
import { motion, useSpring, useMotionValue, useTransform, type Variants } from "motion/react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { AlertTriangle, Info } from "lucide-react";

export async function api<T = any>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, init);
  let json: any;
  try {
    json = await res.json();
  } catch {
    throw new Error(`${res.status} ${res.statusText}`);
  }
  if (!json.ok) {
    const err = new Error(`${json.error ?? "ERROR"}${json.detail ? `: ${json.detail}` : ""}`);
    (err as any).code = json.error;
    throw err;
  }
  return json.data as T;
}

export const fmt = {
  inr: (n: number | null | undefined, digits = 0) => {
    if (n == null) return "—";
    const s = Math.abs(n).toLocaleString("en-IN", { maximumFractionDigits: digits, minimumFractionDigits: digits });
    return n < 0 ? `-₹${s}` : `₹${s}`;
  },
  pct: (n: number | null | undefined, digits = 2) =>
    n == null ? "—" : `${n > 0 ? "+" : ""}${n.toFixed(digits)}%`,
  num: (n: number | null | undefined, digits = 2) => (n == null ? "—" : n.toFixed(digits)),
  time: (s: string | null | undefined) => (s ? new Date(s).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }) : "—"),
  ago: (s: string | null | undefined) => {
    if (!s) return "—";
    const h = (Date.now() - new Date(s).getTime()) / 3600000;
    if (h < 1) return `${Math.max(1, Math.round(h * 60))}m ago`;
    if (h < 48) return `${Math.round(h)}h ago`;
    return `${Math.round(h / 24)}d ago`;
  },
};

export type Tone = "pos" | "neg" | "warn" | "flat";

const TONE_HEX: Record<Tone, string> = {
  pos: "#10b981",
  neg: "#ef4444",
  warn: "#f59e0b",
  flat: "#71717a",
};

/** Shared terminal easing — snappy decel like Linear */
export const EASE_OUT: [number, number, number, number] = [0.21, 1.02, 0.73, 1];

/* ------------------------------------------------------------------ */
/* AnimatedNumber — spring count-up that renders without re-renders    */
/* ------------------------------------------------------------------ */
export function AnimatedNumber({
  value,
  format,
  className,
  stiffness = 74,
  damping = 22,
}: {
  value: number;
  format: (n: number) => string;
  className?: string;
  stiffness?: number;
  damping?: number;
}) {
  const mv = useMotionValue(0);
  const spring = useSpring(mv, { stiffness, damping });
  const display = useTransform(spring, (v) => format(v));
  React.useEffect(() => { mv.set(value); }, [value, mv]);
  return <motion.span className={className}>{display}</motion.span>;
}

/* ------------------------------------------------------------------ */
/* Stagger / StaggerItem — orchestrated entrance groups                */
/* ------------------------------------------------------------------ */
export function Stagger({
  children,
  className,
  gap = 0.06,
  delay = 0,
}: {
  children: React.ReactNode;
  className?: string;
  gap?: number;
  delay?: number;
}) {
  return (
    <motion.div
      className={className}
      initial="hidden"
      animate="show"
      variants={{ hidden: {}, show: { transition: { staggerChildren: gap, delayChildren: delay } } }}
    >
      {children}
    </motion.div>
  );
}

export function StaggerItem({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <motion.div
      className={className}
      variants={{
        hidden: { opacity: 0, y: 14 },
        show: { opacity: 1, y: 0, transition: { duration: 0.45, ease: EASE_OUT } },
      }}
    >
      {children}
    </motion.div>
  );
}

/* ------------------------------------------------------------------ */
/* Sparkline — inline SVG area chart, draws itself in                  */
/* ------------------------------------------------------------------ */
export function Sparkline({
  data,
  tone = "pos",
  width = 128,
  height = 40,
  strokeWidth = 1.75,
  className = "",
}: {
  data: number[];
  tone?: Tone;
  width?: number;
  height?: number;
  strokeWidth?: number;
  className?: string;
}) {
  const gid = React.useId().replace(/[^a-zA-Z0-9]/g, "");
  if (!data || data.length < 2) return null;
  const min = Math.min(...data);
  const max = Math.max(...data);
  const span = max - min || 1;
  const pad = strokeWidth + 1;
  const pts = data.map((v, i) => {
    const x = (i / (data.length - 1)) * (width - pad * 2) + pad;
    const y = height - pad - ((v - min) / span) * (height - pad * 2);
    return [x, y] as const;
  });
  const line = pts.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const area = `${line} L${pts[pts.length - 1][0].toFixed(1)},${height} L${pts[0][0].toFixed(1)},${height} Z`;
  const color = TONE_HEX[tone];
  const last = pts[pts.length - 1];
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      width={width}
      height={height}
      className={className}
      role="img"
      aria-label="sparkline"
      preserveAspectRatio="none"
    >
      <defs>
        <linearGradient id={`sg${gid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.32" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <motion.path
        d={area}
        fill={`url(#sg${gid})`}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.7, delay: 0.45, ease: "easeOut" }}
      />
      <motion.path
        d={line}
        fill="none"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
        initial={{ pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: 1.15, ease: EASE_OUT }}
      />
      <motion.circle
        cx={last[0]}
        cy={last[1]}
        r={strokeWidth + 0.6}
        fill={color}
        initial={{ scale: 0, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ delay: 0.95, duration: 0.25, ease: "backOut" }}
        style={{ transformOrigin: `${last[0]}px ${last[1]}px` }}
      />
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Meter — spring-filled horizontal progress bar (0–100)               */
/* ------------------------------------------------------------------ */
export function Meter({
  value,
  tone = "pos",
  className = "",
  height = 5,
}: {
  value: number;
  tone?: Tone;
  className?: string;
  height?: number;
}) {
  const clamped = Math.max(0, Math.min(100, value));
  return (
    <div
      className={`w-full rounded-full bg-muted overflow-hidden ${className}`}
      style={{ height }}
      role="progressbar"
      aria-valuenow={Math.round(clamped)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <motion.div
        className="h-full rounded-full"
        initial={{ width: "0%" }}
        animate={{ width: `${clamped}%` }}
        transition={{ type: "spring", stiffness: 62, damping: 18 }}
        style={{ background: TONE_HEX[tone], boxShadow: `0 0 10px ${TONE_HEX[tone]}55` }}
      />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Badges                                                              */
/* ------------------------------------------------------------------ */
export function MockBadge({ className = "" }: { className?: string }) {
  return (
    <Badge variant="outline" className={`border-amber-500/50 bg-amber-500/10 text-amber-600 dark:text-amber-300 text-[10px] font-bold tracking-widest ${className}`}>
      MOCK DATA
    </Badge>
  );
}

export function UnofficialBadge({ className = "" }: { className?: string }) {
  return (
    <Badge variant="outline" className={`border-orange-500/50 bg-orange-500/10 text-orange-600 dark:text-orange-300 text-[10px] font-bold tracking-widest ${className}`}>
      UNOFFICIAL
    </Badge>
  );
}

export function SimBadge({ className = "" }: { className?: string }) {
  return (
    <Badge variant="outline" className={`border-violet-400/50 bg-violet-400/10 text-violet-600 dark:text-violet-300 text-[10px] font-bold tracking-widest ${className}`}>
      SIMULATED
    </Badge>
  );
}

export function VerdictBadge({ verdict }: { verdict: string }) {
  const map: Record<string, string> = {
    BUY: "border-emerald-500/50 bg-emerald-500/15 text-emerald-600 dark:text-emerald-300",
    BULLISH: "border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300",
    SELL: "border-red-500/50 bg-red-500/15 text-red-600 dark:text-red-400",
    BEARISH: "border-red-500/40 bg-red-500/10 text-red-600 dark:text-red-400",
    HOLD: "border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-300",
    NEUTRAL: "border-zinc-400/30 bg-zinc-400/10 text-zinc-500 dark:text-zinc-300",
    NO_TRADE: "border-zinc-400/40 bg-zinc-400/10 text-zinc-500 dark:text-zinc-300",
    ALLOWED: "border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300",
    BLOCKED: "border-red-500/40 bg-red-500/10 text-red-600 dark:text-red-400",
    VETO: "border-red-500/50 bg-red-500/15 text-red-600 dark:text-red-400 font-bold",
    CHALLENGE: "border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-300",
    SUPPORT: "border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300",
  };
  return (
    <Badge variant="outline" className={`${map[verdict] ?? "border-zinc-400/30 text-zinc-500 dark:text-zinc-300"} text-[10px] font-bold tracking-widest`}>
      <span className="mr-1 inline-block h-1.5 w-1.5 rounded-full bg-current" />
      {verdict.replace(/_/g, " ")}
    </Badge>
  );
}

/* ------------------------------------------------------------------ */
/* Kpi — hero stat card, cascades in with optional index delay         */
/* ------------------------------------------------------------------ */
export function Kpi({
  title,
  value,
  sub,
  tone,
  icon,
  spark,
  sparkTone,
  index = 0,
}: {
  title: string;
  value: React.ReactNode;
  sub?: React.ReactNode;
  tone?: Tone;
  icon?: React.ReactNode;
  spark?: number[] | null;
  sparkTone?: Tone;
  index?: number;
}) {
  const toneCls = tone === "pos" ? "text-emerald-500 dark:text-emerald-400"
    : tone === "neg" ? "text-red-500 dark:text-red-400"
    : tone === "warn" ? "text-amber-500 dark:text-amber-400" : "";
  return (
    <motion.div
      className="h-full"
      initial={{ opacity: 0, y: 18, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.55, delay: 0.04 + index * 0.07, ease: EASE_OUT }}
    >
      <Card className="card-lift relative overflow-hidden p-4 h-full">
        {tone && tone !== "flat" && (
          <div
            className="absolute inset-x-0 top-0 h-px"
            style={{ background: `linear-gradient(90deg, transparent, ${TONE_HEX[tone]}80, transparent)` }}
          />
        )}
        <div className="flex items-center justify-between gap-2">
          <div className="text-[10px] uppercase tracking-[0.12em] text-muted-foreground font-semibold truncate">{title}</div>
          {icon && <div className="text-muted-foreground/60 shrink-0">{icon}</div>}
        </div>
        <div className="mt-2 flex items-end justify-between gap-3">
          <div className={`num text-[22px] leading-tight font-semibold tracking-tight ${toneCls}`}>{value}</div>
          {spark && spark.length > 1 && (
            <Sparkline data={spark} tone={sparkTone ?? tone ?? "flat"} className="mb-1 shrink-0 opacity-90" />
          )}
        </div>
        {sub ? <div className="text-[11px] text-muted-foreground mt-1.5 truncate">{sub}</div> : null}
      </Card>
    </motion.div>
  );
}

/* ------------------------------------------------------------------ */
/* SectionTitle — with optional eyebrow kicker                         */
/* ------------------------------------------------------------------ */
export function SectionTitle({
  title,
  subtitle,
  right,
  eyebrow,
}: {
  title: string;
  subtitle?: string;
  right?: React.ReactNode;
  eyebrow?: string;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 mb-5">
      <div className="min-w-0">
        {eyebrow && (
          <motion.div
            className="text-[10px] font-bold uppercase tracking-[0.18em] text-primary/80 mb-1"
            initial={{ opacity: 0, x: -8 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.4, ease: EASE_OUT }}
          >
            {eyebrow}
          </motion.div>
        )}
        <h2 className="text-xl font-semibold tracking-tight">{title}</h2>
        {subtitle ? <p className="text-[13px] text-muted-foreground mt-1 max-w-3xl leading-relaxed">{subtitle}</p> : null}
      </div>
      {right}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* NoticeBox — inline system notice                                    */
/* ------------------------------------------------------------------ */
export function NoticeBox({ kind = "info", children }: { kind?: "info" | "warn"; children: React.ReactNode }) {
  return (
    <div className={`flex gap-2.5 rounded-lg border p-3 text-xs leading-relaxed ${kind === "warn"
      ? "border-amber-500/35 bg-amber-500/[0.07] text-amber-700 dark:text-amber-300"
      : "border-border bg-muted/40 text-muted-foreground"}`}>
      <span className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md ${kind === "warn" ? "bg-amber-500/15" : "bg-muted"}`}>
        {kind === "warn" ? <AlertTriangle className="h-3.5 w-3.5" /> : <Info className="h-3.5 w-3.5" />}
      </span>
      <div>{children}</div>
    </div>
  );
}

export function Loading({ rows = 3 }: { rows?: number }) {
  return (
    <div className="space-y-3">
      {Array.from({ length: rows }).map((_, i) => (
        <Skeleton key={i} className="h-14 w-full rounded-xl" style={{ animationDelay: `${i * 120}ms` }} />
      ))}
    </div>
  );
}

export function ErrorNote({ error }: { error: Error | null }) {
  if (!error) return null;
  return <NoticeBox kind="warn"><b>{error.message}</b> — the app degrades gracefully instead of inventing data.</NoticeBox>;
}

export function ResearchDisclaimer() {
  return (
    <NoticeBox>
      AI research output for the personal use of the operator — <b>not investment advice</b>, not from a SEBI-registered Research Analyst, and not a solicitation. Market investments are subject to risk. Past or simulated performance never guarantees future results. See <b>Compliance &amp; Audit</b> for the full disclaimer set.
    </NoticeBox>
  );
}

export const pnlCls = (n: number) => (n > 0 ? "text-emerald-500 dark:text-emerald-400" : n < 0 ? "text-red-500 dark:text-red-400" : "");
