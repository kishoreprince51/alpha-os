"use client";

/**
 * CEO CHAT — the owner's direct line to the Chief Investment Officer.
 * Answers are grounded in real company records; citations are attached.
 */
import * as React from "react";
import { motion, AnimatePresence } from "motion/react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { api, EASE_OUT } from "@/components/alpha/shared";
import { cn } from "@/lib/utils";

type ChatMsg = {
  role: "OWNER" | "CEO"; text: string; ts: string; citations?: any[];
  mode?: "LLM" | "FALLBACK"; llmError?: { code?: string; message?: string } | null;
};

const SUGGESTIONS = [
  "What is happening in the market?",
  "What are your best opportunities today?",
  "Why did the risk manager reject a trade?",
  "What does the Kronos desk predict?",
  "What is the team researching now?",
  "Should we stay out of the market today?",
  "Give me the daily report.",
];

export function CeoChat({ onClose }: { onClose: () => void }) {
  const [history, setHistory] = React.useState<ChatMsg[] | null>(null);
  const [q, setQ] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);
  const scrollRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    api("/api/ceo/chat").then((d: any) => setHistory(d.history)).catch(() => setHistory([]));
  }, []);

  React.useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [history, busy]);

  const ask = async (question: string) => {
    if (!question.trim() || busy) return;
    setErr(null);
    setBusy(true);
    setHistory((h) => [...(h ?? []), { role: "OWNER", text: question, ts: new Date().toISOString() }]);
    setQ("");
    try {
      const res: any = await api("/api/ceo/chat", { method: "POST", body: JSON.stringify({ question }) });
      setHistory((h) => [
        ...(h ?? []),
        { role: "CEO", text: res.answer, ts: new Date().toISOString(), citations: res.citations, mode: res.mode, llmError: res.llmError },
      ]);
    } catch (e: any) {
      setErr(String(e.message ?? e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 24, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 20, scale: 0.97 }}
      transition={{ duration: 0.32, ease: EASE_OUT }}
      className="flex h-[min(600px,78vh)] w-[min(560px,94vw)] flex-col overflow-hidden rounded-2xl border bg-card/95 shadow-2xl backdrop-blur"
    >
      {/* header */}
      <div className="flex items-center gap-3 border-b bg-gradient-to-r from-amber-500/15 to-transparent px-4 py-3">
        <div className="relative flex h-10 w-10 items-center justify-center rounded-xl border border-amber-500/40 bg-amber-500/15 text-lg font-bold text-amber-500">
          α
          <span className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-card bg-emerald-500" />
        </div>
        <div className="min-w-0">
          <div className="text-sm font-semibold">The CEO · Chief Investment Officer</div>
          <div className="text-[10px] text-muted-foreground">Answers from real company records — never invented</div>
        </div>
        <button onClick={onClose} className="ml-auto rounded-md border px-2 py-1 text-xs hover:bg-accent">Close</button>
      </div>

      {/* messages */}
      <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto p-4">
        {!history && <p className="text-sm text-muted-foreground">Opening the line to the CEO…</p>}
        {history?.length === 0 && (
          <div className="rounded-lg border border-dashed p-4 text-center">
            <p className="text-sm text-muted-foreground">Ask me anything about the company's research, meetings, risks or recommendations.</p>
            <div className="mt-3 flex flex-wrap justify-center gap-1.5">
              {SUGGESTIONS.map((s) => (
                <button key={s} onClick={() => ask(s)}
                  className="rounded-full border bg-background/60 px-2.5 py-1 text-[11px] hover:border-primary/40 hover:text-primary">
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}
        <AnimatePresence initial={false}>
          {history?.map((m, i) => (
            <motion.div
              key={i}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              className={cn("flex", m.role === "OWNER" ? "justify-end" : "justify-start")}
            >
              <div className={cn(
                "max-w-[85%] rounded-2xl px-3.5 py-2.5 text-[13px] leading-relaxed",
                m.role === "OWNER"
                  ? "rounded-br-sm bg-primary text-primary-foreground"
                  : "rounded-bl-sm border bg-background/70",
              )}>
                {m.text}
                {m.role === "CEO" && m.mode === "FALLBACK" && (
                  <div className="mt-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-1.5 text-[10px] leading-snug text-amber-600 dark:text-amber-400">
                    <span className="font-semibold">Language model not used</span> — deterministic record summary
                    {m.llmError?.code ? ` (${m.llmError.code})` : ""}. <button className="underline" onClick={() => ask(m.text.match(/\"([^\"]{0,80})\"/)?.[1] ?? "")} style={{ all: "unset", cursor: "pointer", textDecoration: "underline" }}>Retry</button>
                  </div>
                )}
                {m.citations?.length ? (
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {m.citations.slice(0, 4).map((c: any, j: number) => (
                      <Badge key={j} variant="outline" className="text-[8px] text-muted-foreground">{c.label}</Badge>
                    ))}
                  </div>
                ) : null}
              </div>
            </motion.div>
          ))}
        </AnimatePresence>
        {busy && (
          <div className="flex justify-start">
            <div className="flex items-center gap-1.5 rounded-2xl rounded-bl-sm border bg-background/70 px-3.5 py-3">
              {[0, 1, 2].map((d) => (
                <motion.span key={d}
                  animate={{ opacity: [0.25, 1, 0.25] }}
                  transition={{ duration: 1.1, repeat: Infinity, delay: d * 0.18 }}
                  className="h-1.5 w-1.5 rounded-full bg-primary" />
              ))}
              <span className="ml-1 text-[11px] text-muted-foreground">CEO is checking the records…</span>
            </div>
          </div>
        )}
        {err && <p className="text-xs text-red-400">{err}</p>}
      </div>

      {/* composer */}
      <form className="flex gap-2 border-t p-3" onSubmit={(e) => { e.preventDefault(); ask(q); }}>
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Ask the CEO…"
          maxLength={600}
          className="flex-1 rounded-lg border bg-background/70 px-3 py-2 text-sm outline-none focus:border-primary/50"
        />
        <Button type="submit" size="sm" disabled={busy || !q.trim()}>Ask</Button>
      </form>
    </motion.div>
  );
}
