"use client";

/**
 * TELEGRAM CONNECTION — the CEO's outbound channel. Setup guide, connect form
 * (token stored server-side, only a masked hint ever returns), quiet hours,
 * delivery log. Honest NOT-CONNECTED state when unconfigured.
 */
import * as React from "react";
import { motion } from "motion/react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { api, EASE_OUT } from "@/components/alpha/shared";
import { cn } from "@/lib/utils";

export function TelegramView() {
  const [data, setData] = React.useState<any>(null);
  const [err, setErr] = React.useState<string | null>(null);
  const [botToken, setBotToken] = React.useState("");
  const [chatId, setChatId] = React.useState("");
  const [ownerUserId, setOwnerUserId] = React.useState("");
  const [inbound, setInbound] = React.useState<any>(null);
  const [busy, setBusy] = React.useState(false);
  const { toast } = useToast();

  const load = React.useCallback(() => {
    api("/api/telegram")
      .then((d: any) => setData(d))
      .catch((e) => setErr(String(e.message ?? e)));
    api("/api/telegram", { method: "POST", body: JSON.stringify({ action: "inbound_status" }) })
      .then((d: any) => setInbound(d.inbound))
      .catch(() => {});
  }, []);
  React.useEffect(load, [load]);

  const act = async (body: Record<string, unknown>, okMsg: string) => {
    setBusy(true);
    try {
      const res: any = await api("/api/telegram", { method: "POST", body: JSON.stringify(body) });
      toast({ title: okMsg, description: res.delivery ? `Delivery: ${res.delivery.status}` : undefined });
      load();
    } catch (e: any) {
      toast({ title: "Telegram action failed", description: String(e.message ?? e), variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  if (err) return <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-400">{err}</div>;
  if (!data) return <div className="p-4 text-sm text-muted-foreground">Checking the telegram line…</div>;

  const s = data.status;
  const deliveries: any[] = data.deliveries ?? [];

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <header className="flex flex-wrap items-center gap-3">
        <div className="rounded-lg border border-sky-500/40 bg-sky-500/10 px-3 py-1.5 text-sm font-bold text-sky-600 dark:text-sky-300">
          TELEGRAM — CEO CHANNEL
        </div>
        <Badge variant="outline" className={cn("text-[10px]", s.enabled ? "border-emerald-500/40 text-emerald-500" : "border-amber-500/40 text-amber-500")}>
          {s.enabled ? `CONNECTED${s.botUsername ? ` · @${s.botUsername}` : ""}` : "NOT CONNECTED"}
        </Badge>
        <span className="text-xs text-muted-foreground">
          The CEO sends briefings, alerts and recommendations — never order execution.
        </span>
      </header>

      {/* status card */}
      <div className="rounded-xl border bg-card/60 p-4">
        <div className="grid gap-3 sm:grid-cols-4">
          <Stat label="Bot" value={s.botUsername ? `@${s.botUsername}` : s.configured ? "configured" : "—"} ok={s.configured} />
          <Stat label="Token" value={s.tokenHint ?? "not set"} ok={s.configured} />
          <Stat label="Chat ID" value={s.chatId ?? "—"} ok={!!s.chatId} />
          <Stat label="Quiet hours" value={`${s.quietStartH}:00–${s.quietEndH}:00 IST`} ok />
        </div>
        <p className="mt-3 text-[11px] text-muted-foreground">
          The bot token is stored server-side only and is never exposed to the browser. Messages are throttled to one per {s.minGapMin} minutes and silenced during quiet hours.
        </p>
        {s.enabled && (
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" disabled={busy} onClick={() => act({ action: "test" }, "Test message sent")}>Send test message</Button>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => act({ action: "disconnect" }, "Channel paused")}>Pause channel</Button>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => act({ action: "configure", enabled: true }, "Channel resumed")}>Resume</Button>
          </div>
        )}
      </div>

      {/* connect form */}
      {!s.configured && (
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, ease: EASE_OUT }}
          className="rounded-xl border bg-card/60 p-4">
          <h3 className="mb-3 text-sm font-semibold">Connect your Telegram in 3 steps</h3>
          <ol className="mb-4 space-y-1.5 text-[13px] text-muted-foreground">
            <li><b className="text-foreground">1.</b> Open Telegram, search <b className="text-foreground">@BotFather</b>, send <code className="rounded bg-muted px-1">/newbot</code>, follow the prompts and copy the bot token (looks like <code className="rounded bg-muted px-1">123456789:AAF…</code>).</li>
            <li><b className="text-foreground">2.</b> Send any message to your new bot, then open <code className="rounded bg-muted px-1">https://api.telegram.org/bot&lt;TOKEN&gt;/getUpdates</code> and copy your numeric chat <b className="text-foreground">id</b> (or ask <b className="text-foreground">@userinfobot</b>).</li>
            <li><b className="text-foreground">3.</b> Paste both below — the office verifies them with a live probe before saving.</li>
          </ol>
          <div className="grid gap-3 sm:grid-cols-[2fr_1fr_auto]">
            <div className="space-y-1">
              <Label htmlFor="tg-token" className="text-xs">Bot token</Label>
              <Input id="tg-token" type="password" placeholder="123456789:AAF…" value={botToken} onChange={(e) => setBotToken(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="tg-chat" className="text-xs">Chat ID</Label>
              <Input id="tg-chat" placeholder="123456789" value={chatId} onChange={(e) => setChatId(e.target.value)} />
            </div>
            <div className="flex items-end">
              <Button disabled={busy || !botToken || !chatId} onClick={() => act({ action: "connect", botToken, chatId }, "CEO channel connected")}>
                {busy ? "Verifying…" : "Connect"}
              </Button>
            </div>
          </div>
        </motion.div>
      )}

      {/* delivery log */}
      <div className="rounded-xl border bg-card/60 p-4">
        <h3 className="mb-2 text-sm font-semibold">Delivery log</h3>
        {deliveries.length === 0 ? (
          <p className="text-xs text-muted-foreground">No delivery attempts recorded yet.</p>
        ) : (
          <div className="space-y-1">
            {deliveries.map((d) => (
              <div key={d.id} className="flex items-center gap-2 rounded-md border bg-background/40 px-2.5 py-1.5 text-xs">
                <Badge variant="outline" className="text-[8px]">{d.kind}</Badge>
                <span className={cn("font-medium",
                  d.status === "SENT" ? "text-emerald-500" :
                  d.status === "FAILED" ? "text-red-400" : "text-amber-500")}>{d.status}</span>
                <span className="min-w-0 flex-1 truncate text-muted-foreground">{d.text}</span>
                <span className="num text-[10px] text-muted-foreground">
                  {new Date(d.createdAt).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" })}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Alpha 3.0: two-way channel — owner id + inbound polling */}
      <div className="rounded-xl border bg-card/60 p-4">
        <h3 className="mb-1 text-sm font-semibold">Two-way channel (Owner ↔ CEO)</h3>
        <p className="mb-3 text-[11px] text-muted-foreground">
          Turn the bot into a private two-way line. Only the configured Owner <b>user id</b> (not a username) may talk to the
          CEO or decide approvals — everyone else is logged and ignored. Send <code className="rounded bg-muted px-1">/start</code> to
          your bot and read your numeric id from <code className="rounded bg-muted px-1">api.telegram.org/bot&lt;TOKEN&gt;/getUpdates</code> (message → from → id).
        </p>
        <div className="grid gap-3 sm:grid-cols-[1fr_auto_auto]">
          <div className="space-y-1">
            <Label htmlFor="tg-owner" className="text-xs">Owner Telegram user id</Label>
            <Input id="tg-owner" placeholder="e.g. 123456789" value={ownerUserId} onChange={(e) => setOwnerUserId(e.target.value)} />
          </div>
          <div className="flex items-end">
            <Button variant="outline" disabled={busy || !ownerUserId} onClick={() => act({ action: "configure_inbound", ownerUserId }, "Owner user id saved")}>Save id</Button>
          </div>
          <div className="flex items-end">
            <Button disabled={busy} onClick={() => act({ action: "configure_inbound", pollEnabled: !(inbound?.pollEnabled) }, inbound?.pollEnabled ? "Inbound polling disabled" : "Inbound polling enabled")}>
              {inbound?.pollEnabled ? "Disable inbound" : "Enable inbound"}
            </Button>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px]">
          <Badge variant="outline" className={cn(inbound?.pollEnabled ? "border-emerald-500/40 text-emerald-500" : "border-amber-500/40 text-amber-500")}>
            {inbound?.pollEnabled ? "POLLING ACTIVE" : "POLLING OFF"}
          </Badge>
          <span className="text-muted-foreground">owner id: {inbound?.ownerUserIdConfigured ? `configured (${inbound.ownerUserIdMasked})` : "not set"} · approvals expire after {inbound?.approvalTtlMin ?? 15} min</span>
        </div>
        <p className="mt-2 text-[11px] text-muted-foreground">
          Try it: “CEO, what is happening in today's market?”, “How much of today's budget is available?”, “Show me the skills status”, “Pause all research activities”. Approvals arrive with Approve / Reject / More info / Defer buttons.
        </p>
      </div>

      <p className="text-[11px] leading-relaxed text-muted-foreground">
        Note: the bot token gives full control of the bot — treat it like a password. Project Alpha stores it in its
        server database only; the API returns a masked hint (…{s.tokenHint?.replace("…", "") ?? "————"}). Telegram is
        advisory communication: no order can ever be placed through it.
      </p>
    </div>
  );
}

function Stat({ label, value, ok }: { label: string; value: string; ok?: boolean }) {
  return (
    <div className="rounded-lg border bg-background/40 px-3 py-2">
      <div className="text-[9px] font-bold uppercase tracking-widest text-muted-foreground">{label}</div>
      <div className={cn("num truncate text-[13px] font-medium", ok ? "text-foreground" : "text-muted-foreground")}>{value}</div>
    </div>
  );
}
