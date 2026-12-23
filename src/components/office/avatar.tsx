"use client";

/**
 * Office employee avatar — a billboard character in the isometric scene.
 *
 * EVERYTHING here is driven by real backend state: the pose comes from the
 * agent's actual OfficeState, the bubble shows its actual last saved message,
 * typing dots appear only while its LLM call is in flight, and walking happens
 * only when its real location target changed (desk ⇄ conference seat ⇄ CEO
 * cabin). Paths come from lib/office/nav.ts — no walking through furniture.
 * Reduced-motion users get instant repositioning.
 */
import * as React from "react";
import { motion, AnimatePresence, useReducedMotion } from "motion/react";
import { cn } from "@/lib/utils";
import { STATE_META, type RosterEntry } from "@/lib/office/roster";
import type { AgentView } from "@/lib/office/state";
import { iso, findPath, legMs, type Pt } from "@/lib/office/nav";

export type AvatarTarget = { pt: Pt; key: string; pose: "sit" | "stand" };

export function AgentAvatar({
  entry, agent, target, typing = false, speaker = false, stale = false,
  strolling = false, onPick, bubbleMs = 45_000, allowBubble = true,
}: {
  entry: RosterEntry;
  agent: AgentView;
  target: AvatarTarget;
  typing?: boolean;
  speaker?: boolean;
  stale?: boolean;
  strolling?: boolean;
  onPick?: (role: string) => void;
  bubbleMs?: number;
  allowBubble?: boolean;
}) {
  const reduce = useReducedMotion();

  // ── self-contained waypoint walker ──
  const [pos, setPos] = React.useState<Pt>(target.pt);
  const [leg, setLeg] = React.useState<{ path: Pt[]; i: number } | null>(null);
  const prevKey = React.useRef(target.key);
  const fromRef = React.useRef<Pt>(target.pt);

  React.useEffect(() => {
    if (prevKey.current === target.key) return;
    prevKey.current = target.key;
    const from = leg ? leg.path[leg.i] : pos;
    fromRef.current = from;
    if (reduce) { queueMicrotask(() => { setPos(target.pt); setLeg(null); }); return; }
    const path = findPath(from, target.pt);
    if (path.length <= 1) { queueMicrotask(() => { setPos(target.pt); setLeg(null); }); return; }
    queueMicrotask(() => setLeg({ path, i: 1 }));
     
  }, [target.key]);

  const renderPt = leg ? leg.path[leg.i] : pos;
  const prevPt = leg && leg.i > 0 ? leg.path[leg.i - 1] : renderPt;
  const [sx, sy] = iso(renderPt.x, renderPt.y);
  const walking = !!leg && !reduce;
  const facing = renderPt.x - prevPt.x >= 0 ? 1 : -1;
  const depth = Math.round(renderPt.x + renderPt.y);

  const meta = STATE_META[agent.state] ?? STATE_META.IDLE;
  const busyTyping = typing || ["ANALYSING", "READING_NEWS", "RUNNING_FORECAST", "PREPARING_REPORT", "CHAIRING"].includes(agent.state);
  const speaking = agent.state === "DISCUSSING" || speaker;
  const seated = !walking && target.pose === "sit";

  // speech bubble — real last message, only for the freshest speakers
  const [showBubble, setShowBubble] = React.useState(false);
  const msgTs = agent.lastMessage ? new Date(agent.lastMessage.ts).getTime() : 0;
  const fresh = allowBubble && !stale && !!msgTs && Date.now() - msgTs < bubbleMs;
  React.useEffect(() => {
    queueMicrotask(() => setShowBubble(fresh));
    if (!fresh) return;
    const t = setTimeout(() => setShowBubble(false), Math.max(1000, bubbleMs - (Date.now() - msgTs)));
    return () => clearTimeout(t);
  }, [fresh, msgTs, bubbleMs]);

  return (
    <motion.div
      className="absolute z-20"
      style={{ left: 0, top: 0, zIndex: 20 + depth, transform: "translate(-50%, -100%)" }}
      initial={false}
      animate={{ left: sx, top: sy }}
      transition={walking ? { duration: legMs(prevPt, renderPt) / 1000, ease: "linear" } : { duration: 0.35, ease: "easeOut" }}
      onAnimationComplete={() => {
        if (!leg) return;
        if (leg.i < leg.path.length - 1) setLeg({ path: leg.path, i: leg.i + 1 });
        else { setPos(target.pt); setLeg(null); }
      }}
    >
      <button
        type="button"
        aria-label={`${entry.name}, ${entry.title} — ${meta.label}`}
        onClick={() => onPick?.(entry.role)}
        className="group relative flex flex-col items-center focus-visible:outline-none"
      >
        {/* speech bubble — the agent's actual last message */}
        <AnimatePresence>
          {showBubble && agent.lastMessage && !walking && (
            <motion.div
              initial={{ opacity: 0, y: 10, scale: 0.85 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 6, scale: 0.9 }}
              transition={{ type: "spring", stiffness: 380, damping: 26 }}
              className="absolute bottom-full left-1/2 z-40 mb-2 w-[172px] -translate-x-1/2"
            >
              <div className="relative rounded-lg border border-primary/30 bg-popover/95 px-2.5 py-1.5 text-left shadow-xl backdrop-blur">
                <div className="mb-0.5 flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-primary">
                  {entry.name}
                  <span className="rounded bg-primary/15 px-1 py-px text-[9px] text-primary/90">{agent.lastMessage.phase}</span>
                </div>
                <p className="line-clamp-2 text-[11px] leading-snug text-popover-foreground/90">{agent.lastMessage.content}</p>
                <span className="absolute -bottom-1 left-1/2 h-2 w-2 -translate-x-1/2 rotate-45 border-b border-r border-primary/30 bg-popover/95" />
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* typing indicator — only while the agent's LLM call is in flight */}
        <AnimatePresence>
          {typing && (
            <motion.div
              initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 4 }}
              className="absolute bottom-full left-1/2 z-40 mb-1 flex -translate-x-1/2 items-center gap-1 rounded-full border bg-card/95 px-2 py-1 shadow-md"
              title={`${entry.name} is generating a response`}
            >
              {[0, 1, 2].map((i) => (
                <span key={i} className="ov-dot" style={{ background: entry.accent, animationDelay: `${i * 0.14}s` }} />
              ))}
            </motion.div>
          )}
        </AnimatePresence>

        {/* the character */}
        <div
          className={cn(
            "relative transition-[filter,opacity] duration-500",
            stale && "opacity-45 saturate-0",
          )}
          style={{ width: 42, height: 62 }}
        >
          <svg viewBox="0 0 44 62" className={cn("h-full w-full overflow-visible", walking && "ov-walk")} style={{ transform: `scaleX(${facing})` }}>
            {/* ground halo */}
            <ellipse cx="22" cy="58" rx="12.5" ry="3.4" fill={meta.color} opacity="0.2" />
            <ellipse cx="22" cy="58" rx="12.5" ry="3.4" fill="none" stroke={meta.color} strokeWidth="1" opacity="0.5" />
            {/* speaker glow ring */}
            {speaking && (
              <ellipse cx="22" cy="58" rx="15" ry="4.2" fill="none" stroke="#67e8f9" strokeWidth="1.4" className="ov-pulse-ring" style={{ transformOrigin: "22px 58px" }} />
            )}
            {agent.state === "ERROR" && (
              <circle cx="22" cy="30" r="24" fill="none" stroke="#ef4444" strokeWidth="1.2" className="ov-pulse-ring" style={{ transformOrigin: "22px 30px" }} />
            )}

            {/* legs — visible when standing/walking, tucked when seated */}
            {!seated && (
              <g className="ov-legs">
                <rect className="ov-leg-l" x="15.5" y="46" width="5" height="12" rx="2.4" fill="#3f3a44" />
                <rect className="ov-leg-r" x="23.5" y="46" width="5" height="12" rx="2.4" fill="#35303a" />
              </g>
            )}

            {/* body group with idle bob / typing arms */}
            <g className={cn("ov-bob", busyTyping && !walking && "ov-typing")} style={{ transformOrigin: "22px 58px" }}>
              <g className={busyTyping && !walking ? "ov-arms" : undefined} style={{ transformOrigin: "22px 34px" }}>
                <rect x="5.5" y="31" width="7" height="15" rx="3.5" fill={entry.skin} stroke="rgba(0,0,0,0.18)" strokeWidth="0.8" />
                <rect x="31.5" y="31" width="7" height="15" rx="3.5" fill={entry.skin} stroke="rgba(0,0,0,0.18)" strokeWidth="0.8" />
              </g>
              <rect x="10" y="27" width="24" height="26" rx="10" fill={entry.accent} stroke="rgba(0,0,0,0.28)" strokeWidth="1" />
              <rect x="12.5" y="30" width="19" height="12" rx="7" fill="rgba(255,255,255,0.16)" />
              {entry.role === "MASTER_MANAGER" && <path d="M19 28 L25 28 L23.6 40 L22 42 L20.4 40 Z" fill="#fde68a" stroke="#b45309" strokeWidth="0.6" />}
              {entry.role === "KRONOS_SPECIALIST" && (
                <g><rect x="12" y="16" width="20" height="3.4" rx="1.7" fill="#1f2937" /><rect x="13" y="13" width="4.5" height="4" rx="2" fill="#c084fc" /><rect x="26.5" y="13" width="4.5" height="4" rx="2" fill="#c084fc" /></g>
              )}
              {entry.role === "RISK_MANAGER" && <rect x="11" y="30.5" width="22" height="2.2" rx="1.1" fill="#facc15" opacity="0.85" />}
              <circle cx="22" cy="18" r="9.5" fill={entry.skin} stroke="rgba(0,0,0,0.18)" strokeWidth="0.8" />
              {entry.woman ? (
                <path d="M12.5 17a9.5 9.5 0 0 1 19 0v6c0 2-1.5 3-3 2.5v-4a6.5 6.5 0 0 0-13 0v4c-1.5.5-3-.5-3-2.5z" fill={entry.hair} />
              ) : (
                <path d="M12.5 17a9.5 9.5 0 0 1 19 0l-.4 1.6c-1.4-3-4.4-4.6-9.1-4.6s-7.7 1.6-9.1 4.6z" fill={entry.hair} />
              )}
              <circle cx="18.6" cy="18.4" r="1.05" fill="#1c1917" />
              <circle cx="25.4" cy="18.4" r="1.05" fill="#1c1917" />
              <path d="M19.6 21.8q2.4 1.7 4.8 0" stroke="#1c1917" strokeWidth="0.9" fill="none" strokeLinecap="round" />
            </g>
          </svg>

          {/* status dot */}
          <span
            className="absolute right-0 top-1 h-2.5 w-2.5 rounded-full border border-background"
            style={{ background: meta.color, boxShadow: `0 0 8px ${meta.color}` }}
          />
        </div>

        {/* name tag — real state, always honest */}
        <div className="mt-0.5 flex flex-col items-center gap-px">
          <span className={cn(
            "flex max-w-full items-center gap-1 truncate rounded-full border border-border bg-card/95 px-1.5 py-px text-[10px] font-semibold leading-tight shadow-sm",
            "group-hover:border-primary/50",
            walking && "border-primary/60",
          )}>
            {strolling && <span title="visual coffee break (idle)" aria-label="coffee break">☕</span>}
            {entry.name}
          </span>
          <span
            className="max-w-full truncate rounded-full border border-border/60 bg-card/95 px-1 text-[9px] font-medium leading-tight shadow-sm"
            style={{ color: stale ? "#94a3b8" : meta.color }}
          >
            {stale ? "offline" : meta.label.toLowerCase()}
          </span>
        </div>
      </button>
    </motion.div>
  );
}
