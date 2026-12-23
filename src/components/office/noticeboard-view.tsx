"use client";

/**
 * COMPANY NOTICEBOARD — the owner's information surface: CEO daily message,
 * events, active research, final recommendations, announcements, performance.
 * Pinboard aesthetic; every card carries its data label (SIMULATED etc.).
 */
import * as React from "react";
import { motion } from "motion/react";
import { Badge } from "@/components/ui/badge";
import { api, EASE_OUT } from "@/components/alpha/shared";
import { cn } from "@/lib/utils";

type Post = {
  id: string; kind: string; title: string; body: string; source: string;
  dataLabel: string; pinned: boolean; createdAt: string; payload: any;
};

const KIND_META: Record<string, { label: string; pin: string; paper: string; accent: string }> = {
  CEO_MESSAGE: { label: "CEO DAILY MESSAGE", pin: "#b45309", paper: "bg-amber-50 dark:bg-amber-950/30", accent: "text-amber-700 dark:text-amber-300" },
  EVENTS: { label: "TODAY'S EVENTS", pin: "#1d4ed8", paper: "bg-blue-50 dark:bg-blue-950/30", accent: "text-blue-700 dark:text-blue-300" },
  RESEARCH: { label: "ACTIVE RESEARCH", pin: "#166534", paper: "bg-emerald-50 dark:bg-emerald-950/30", accent: "text-emerald-700 dark:text-emerald-300" },
  RECOMMENDATION: { label: "FINAL RECOMMENDATION", pin: "#7c3aed", paper: "bg-violet-50 dark:bg-violet-950/30", accent: "text-violet-700 dark:text-violet-300" },
  ANNOUNCEMENT: { label: "COMPANY ANNOUNCEMENT", pin: "#a16207", paper: "bg-yellow-50 dark:bg-yellow-950/30", accent: "text-yellow-700 dark:text-yellow-300" },
  PERFORMANCE: { label: "DAILY PERFORMANCE", pin: "#0e7490", paper: "bg-cyan-50 dark:bg-cyan-950/30", accent: "text-cyan-700 dark:text-cyan-300" },
  ALERT: { label: "ALERT", pin: "#991b1b", paper: "bg-red-50 dark:bg-red-950/30", accent: "text-red-700 dark:text-red-300" },
};

export function NoticeboardView({ onOpenRecommendations }: { onOpenRecommendations?: () => void }) {
  const [posts, setPosts] = React.useState<Post[] | null>(null);
  const [err, setErr] = React.useState<string | null>(null);

  const load = React.useCallback(() => {
    api("/api/noticeboard?limit=40")
      .then((d: any) => setPosts(d.posts))
      .catch((e) => setErr(String(e.message ?? e)));
  }, []);
  React.useEffect(load, [load]);

  if (err) return <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-400">{err}</div>;
  if (!posts) return <div className="p-4 text-sm text-muted-foreground">Pinning up the notices…</div>;

  const ceo = posts.filter((p) => p.kind === "CEO_MESSAGE");
  const recs = posts.filter((p) => p.kind === "RECOMMENDATION");
  const research = posts.filter((p) => p.kind === "RESEARCH");
  const events = posts.filter((p) => p.kind === "EVENTS");
  const perf = posts.filter((p) => p.kind === "PERFORMANCE");
  const misc = posts.filter((p) => ["ANNOUNCEMENT", "ALERT"].includes(p.kind));

  return (
    <div className="space-y-5">
      <header className="flex items-center gap-3">
        <div className="rounded-lg border border-amber-700/40 bg-amber-600/15 px-3 py-1.5 text-sm font-bold tracking-wide text-amber-700 dark:text-amber-300">
          COMPANY NOTICEBOARD
        </div>
        <span className="text-xs text-muted-foreground">
          Everything the CEO wants you to see — published automatically, labelled honestly.
        </span>
        <button onClick={load} className="ml-auto rounded-md border px-2 py-1 text-xs hover:bg-accent">Refresh</button>
      </header>

      {!posts.length && (
        <div className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
          The board is empty — the CEO publishes the morning briefing automatically (08:00 IST or on boot).
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        {/* CEO message — full width, featured */}
        {ceo.map((p) => (
          <NoticeCard key={p.id} post={p} featured onOpenRecommendations={onOpenRecommendations} />
        ))}
        {recs.slice(0, 4).map((p) => <NoticeCard key={p.id} post={p} onOpenRecommendations={onOpenRecommendations} />)}
        {research.slice(0, 3).map((p) => <NoticeCard key={p.id} post={p} />)}
        {events.slice(0, 2).map((p) => <NoticeCard key={p.id} post={p} />)}
        {perf.slice(0, 2).map((p) => <NoticeCard key={p.id} post={p} />)}
        {misc.slice(0, 6).map((p) => <NoticeCard key={p.id} post={p} />)}
      </div>
    </div>
  );
}

function NoticeCard({ post, featured, onOpenRecommendations }: { post: Post; featured?: boolean; onOpenRecommendations?: () => void }) {
  const meta = KIND_META[post.kind] ?? KIND_META.ANNOUNCEMENT;
  return (
    <motion.article
      layout
      initial={{ opacity: 0, y: 12, rotate: featured ? -0.6 : 0.4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, ease: EASE_OUT }}
      className={cn(
        "relative rounded-md border border-border/70 p-4 shadow-md backdrop-blur-sm",
        meta.paper, featured && "lg:col-span-2 border-2",
      )}
    >
      {/* pin */}
      <span className="absolute left-1/2 top-0 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-black/20 shadow"
        style={{ background: meta.pin }} />
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <span className={cn("text-[10px] font-extrabold tracking-[0.18em]", meta.accent)}>{meta.label}</span>
        <span className="num text-[10px] text-muted-foreground">
          {new Date(post.createdAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })} IST
        </span>
        <span className="ml-auto flex items-center gap-1">
          <Badge variant="outline" className="text-[8px]">{post.source}</Badge>
          <Badge variant="outline" className={cn("text-[8px]", post.dataLabel === "SIMULATED" ? "border-amber-500/40 text-amber-600 dark:text-amber-400" : "")}>
            {post.dataLabel}
          </Badge>
        </span>
      </div>
      <h3 className={cn("font-semibold leading-snug", featured ? "text-base" : "text-sm")}>{post.title}</h3>
      <p className="mt-1.5 whitespace-pre-line text-[13px] leading-relaxed text-foreground/80">{post.body}</p>

      {post.kind === "CEO_MESSAGE" && Array.isArray(post.payload?.watchlist) && post.payload.watchlist.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Watchlist</span>
          {post.payload.watchlist.map((s: string) => (
            <Badge key={s} variant="outline" className="num text-[10px]">{s}</Badge>
          ))}
          {post.payload.mode && (
            <Badge variant="outline" className="ml-auto text-[8px]">briefing mode: {post.payload.mode}</Badge>
          )}
        </div>
      )}
      {post.kind === "RECOMMENDATION" && onOpenRecommendations && (
        <button onClick={onOpenRecommendations} className="mt-3 text-xs font-medium text-primary hover:underline">
          Open full recommendation detail →
        </button>
      )}
    </motion.article>
  );
}
