"use client";

import * as React from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { api, fmt } from "@/components/alpha/shared";

const KEYFRAMES = `
@keyframes breathe { 0%,100% { transform: scale(1); } 50% { transform: scale(1.03); } }
@keyframes blink { 0%,92%,100% { transform: scaleY(1); } 95% { transform: scaleY(0.1); } }
@keyframes earWiggle { 0%,100% { transform: rotate(0deg); } 25% { transform: rotate(6deg); } 75% { transform: rotate(-6deg); } }
@keyframes wingFlap { 0%,100% { transform: rotate(0deg); } 50% { transform: rotate(-8deg); } }
@keyframes think { 0%,100% { transform: translateY(0); } 50% { transform: translateY(-3px); } }
@keyframes speak { 0%,100% { transform: scale(1); } 50% { transform: scale(1.06); } }
`;

function Mascot({ kind, state }: { kind: "fox" | "owl"; state: "idle" | "thinking" | "speaking" | "alert" }) {
  const anim =
    state === "thinking" ? "think 1.2s ease-in-out infinite" :
    state === "speaking" ? "speak 0.6s ease-in-out infinite" :
    state === "alert" ? "earWiggle 0.8s ease-in-out infinite" :
    "breathe 3s ease-in-out infinite";
  const emoji = kind === "fox" ? "🦊" : "🦉";
  const bg = kind === "fox" ? "from-orange-400/30 to-amber-500/10" : "from-slate-200/40 to-blue-300/10";
  return (
    <div className="relative flex h-28 w-28 items-center justify-center">
      <div className={`absolute inset-0 rounded-full bg-gradient-to-br ${bg} blur-xl`} />
      <div style={{ animation: anim }} className="relative text-6xl leading-none select-none">
        {emoji}
        <span className="absolute -top-1 -right-1 text-lg" style={{ animation: "blink 4s ease-in-out infinite" }}>👁️</span>
      </div>
    </div>
  );
}

export function CompanionCenter() {
  const [status, setStatus] = React.useState<any>(null);
  const [active, setActive] = React.useState<"FYNN" | "OLLIE">("FYNN");
  const [messages, setMessages] = React.useState<any[]>([]);
  const [input, setInput] = React.useState("");
  const [streaming, setStreaming] = React.useState(false);
  const [streamText, setStreamText] = React.useState("");
  const [mascotState, setMascotState] = React.useState<"idle" | "thinking" | "speaking" | "alert">("idle");
  const { toast } = useToast();
  const bottomRef = React.useRef<HTMLDivElement>(null);

  const loadStatus = React.useCallback(async () => {
    try { setStatus(await api("/api/companions/status")); } catch { /* ignore */ }
  }, []);
  const loadHistory = React.useCallback(async (agent: "FYNN" | "OLLIE") => {
    try {
      const res = await api(`/api/companions/${agent.toLowerCase()}/history`);
      setMessages(res.history ?? []);
    } catch { setMessages([]); }
  }, []);

  React.useEffect(() => { queueMicrotask(() => { void loadStatus(); }); const t = setInterval(loadStatus, 15000); return () => clearInterval(t); }, [loadStatus]);
  React.useEffect(() => { queueMicrotask(() => { void loadHistory(active); }); }, [active, loadHistory]);

  React.useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: "smooth" }); }, [messages, streamText]);

  const send = async () => {
    const text = input.trim();
    if (!text || streaming) return;
    setInput("");
    setMessages((m) => [...m, { id: `u-${Date.now()}`, role: "OWNER", text, channel: "WEB", createdAt: new Date().toISOString() }]);
    setStreaming(true);
    setMascotState("thinking");
    setStreamText("");
    try {
      const res = await fetch(`/api/companions/${active.toLowerCase()}/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });
      if (!res.body) throw new Error("no stream");
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      let acc = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const lines = buf.split("\n\n");
        buf = lines.pop() ?? "";
        for (const line of lines) {
          if (!line.startsWith("data: ")) continue;
          try {
            const evt = JSON.parse(line.slice(6));
            if (evt.type === "chunk") { acc += evt.text; setStreamText(acc); setMascotState("speaking"); }
            else if (evt.type === "done") {
              setMessages((m) => [...m, { id: evt.id, role: active, text: acc, channel: "WEB", createdAt: new Date().toISOString() }]);
              setStreamText("");
            } else if (evt.type === "error") {
              toast({ title: "Companion error", description: evt.message, variant: "destructive" as any });
            }
          } catch { /* ignore */ }
        }
      }
    } catch (e: any) {
      toast({ title: "Failed to reach companion", description: String(e?.message ?? e), variant: "destructive" as any });
    }
    setStreaming(false);
    setMascotState("idle");
    loadStatus();
  };

  const fynn = status?.fynn;
  const ollie = status?.ollie;
  const currentStatus = active === "FYNN" ? fynn : ollie;
  const currentIdentity = active === "FYNN"
    ? { name: "Fynn", role: "Boss Companion", color: "from-orange-400 to-amber-500", kind: "fox" as const }
    : { name: "Ollie", role: "Constitutional Guardian", color: "from-slate-200 to-blue-300", kind: "owl" as const };

  return (
    <div className="space-y-4">
      <style dangerouslySetInnerHTML={{ __html: KEYFRAMES }} />
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold tracking-tight">Companion Center <span className="text-muted-foreground">· Fynn &amp; Ollie</span></h1>
          <p className="mt-1 max-w-3xl text-xs text-muted-foreground">
            Two real AI companions. Fynn is your Boss Companion. Ollie is your independent Constitutional Guardian.
            Both use the existing LLM provider and persist conversation history. Status reflects real backend state.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {(["FYNN", "OLLIE"] as const).map((id) => {
          const s = id === "FYNN" ? fynn : ollie;
          const isFox = id === "FYNN";
          return (
            <Card key={id} className={active === id ? "border-primary/60" : ""}>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-3 text-sm">
                  <Mascot kind={isFox ? "fox" : "owl"} state={active === id ? mascotState : "idle"} />
                  <div>
                    <div className="text-base font-bold">{isFox ? "Fynn" : "Ollie"}</div>
                    <div className="text-[10px] text-muted-foreground">{isFox ? "Boss Companion" : "Constitutional Guardian"}</div>
                    <div className="mt-1 flex items-center gap-2">
                      <Badge variant="outline" className={s?.online ? "border-emerald-500/40 text-emerald-500" : "border-rose-500/40 text-rose-500"}>
                        {s?.online ? (s?.busy ? "Busy" : "Online") : "Offline"}
                      </Badge>
                      {s?.lastActiveAt && <span className="text-[10px] text-muted-foreground">last active {fmt.time(s.lastActiveAt)}</span>}
                    </div>
                  </div>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                <div className="text-[11px] text-muted-foreground line-clamp-2">{s?.lastMessage ?? "No messages yet."}</div>
                <Button size="sm" variant={active === id ? "default" : "outline"} onClick={() => setActive(id)}>
                  {active === id ? "Chatting" : "Open Chat"}
                </Button>
              </CardContent>
            </Card>
          );
        })}
      </div>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-sm">
            <Mascot kind={currentIdentity.kind} state={mascotState} />
            <span className={`bg-gradient-to-r ${currentIdentity.color} bg-clip-text text-transparent`}>{currentIdentity.name}</span>
            <span className="text-[10px] font-normal text-muted-foreground">{currentIdentity.role}</span>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="h-[360px] overflow-y-auto rounded-md border bg-muted/30 p-3 space-y-2">
            {messages.length === 0 && !streamText && (
              <p className="text-xs text-muted-foreground">Start a conversation with {currentIdentity.name}.</p>
            )}
            {messages.map((m) => (
              <div key={m.id} className={`flex ${m.role === "OWNER" ? "justify-end" : "justify-start"}`}>
                <div className={`max-w-[80%] rounded-lg px-3 py-2 text-xs ${m.role === "OWNER" ? "bg-primary text-primary-foreground" : "bg-card border"}`}>
                  <div className="whitespace-pre-wrap">{m.text}</div>
                  <div className="mt-1 text-[9px] opacity-60">{fmt.time(m.createdAt)}</div>
                </div>
              </div>
            ))}
            {streamText && (
              <div className="flex justify-start">
                <div className="max-w-[80%] rounded-lg border bg-card px-3 py-2 text-xs">
                  <div className="whitespace-pre-wrap">{streamText}</div>
                </div>
              </div>
            )}
            <div ref={bottomRef} />
          </div>
          <div className="flex gap-2">
            <Input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }}
              placeholder={`Message ${currentIdentity.name}…`}
              disabled={streaming}
            />
            <Button onClick={send} disabled={streaming || !input.trim()}>{streaming ? "…" : "Send"}</Button>
          </div>
          <p className="text-[10px] text-muted-foreground">
            {active === "FYNN"
              ? "Fynn coordinates Boss-level tasks but cannot override risk, capital, or the Constitution."
              : "Ollie audits compliance and reports violations directly. Ollie cannot change rules or increase capital."}
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
