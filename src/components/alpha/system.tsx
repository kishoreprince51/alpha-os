"use client";

import * as React from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { api, fmt, Loading, NoticeBox, SectionTitle } from "./shared";
import { Database, ScrollText, Settings2, CalendarDays, ShieldCheck } from "lucide-react";
import { SignOut } from "@/components/auth/sign-out";

export function Providers() {
  const [data, setData] = React.useState<any>(null);
  const [busy, setBusy] = React.useState(false);
  const { toast } = useToast();
  const load = React.useCallback(async () => { try { setData(await api("/api/providers")); } catch {} }, []);
  React.useEffect(() => { queueMicrotask(() => { void load(); }) }, [load]);
  const test = async () => {
    setBusy(true);
    try {
      const res = await api("/api/providers", { method: "POST", body: JSON.stringify({ action: "test_yahoo", symbol: "RELIANCE" }) });
      toast({ title: res.ok ? "Yahoo reachable" : "Yahoo unavailable (degraded, compliant)", description: res.ok ? `₹${res.quote.price} in ${res.latencyMs}ms` : String(res.error ?? "rate limited") });
      await load();
    } catch (e: any) { toast({ title: "Test failed", description: e.message, variant: "destructive" as any }); }
    setBusy(false);
  };
  if (!data) return <div className="space-y-4"><SectionTitle title="Data Provider Status" /><Loading rows={4} /></div>;
  const statusCls = (s: string) => s === "UP" ? "text-emerald-600" : s === "DEGRADED" ? "text-amber-600" : "text-muted-foreground";
  return (
    <div className="space-y-5">
      <SectionTitle title="Data Provider Status" subtitle="Independent adapters with freshness monitoring. Data sources are clearly differentiated: SIMULATED (mock), UNOFFICIAL (Yahoo), LIVE (broker APIs — inert without keys)."
        right={<Button variant="outline" size="sm" onClick={test} disabled={busy}>Test Yahoo (RELIANCE)</Button>} />
      <Card><CardContent className="pt-4">
        <Table>
          <TableHeader><TableRow><TableHead>Provider</TableHead><TableHead>Mode</TableHead><TableHead>Status</TableHead><TableHead>Latency</TableHead><TableHead>Last success</TableHead><TableHead>Last error</TableHead></TableRow></TableHeader>
          <TableBody>
            {data.providers.map((p: any) => (
              <TableRow key={p.provider}>
                <TableCell className="font-medium">{p.provider}</TableCell>
                <TableCell><Badge variant="outline" className="text-[10px]">{p.mode}</Badge></TableCell>
                <TableCell className={`font-semibold ${statusCls(p.status)}`}>{p.status}</TableCell>
                <TableCell className="text-xs">{p.latencyMs ? `${p.latencyMs}ms` : "—"}</TableCell>
                <TableCell className="text-xs text-muted-foreground">{fmt.ago(p.lastSuccessAt)}</TableCell>
                <TableCell className="text-xs text-muted-foreground">{p.lastError ?? "—"}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent></Card>
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm flex items-center gap-2"><Database className="h-4 w-4" /> Engine</CardTitle></CardHeader>
        <CardContent className="text-sm">{data.engine?.status === "UP" ? <>Python engine <b>{data.engine.version}</b> ({data.engine.python}) — deterministic kernel reachable.</> : <span className="text-rose-600">Engine DOWN — {data.engine?.error}</span>}</CardContent>
      </Card>
      <NoticeBox>Compliance rules enforced by design: no scraping of exchange/broker sites; broker data personal-use only; every value in the UI carries its source badge; stale inputs block recommendations.</NoticeBox>
    </div>
  );
}

export function AuditLog() {
  const [entries, setEntries] = React.useState<any[]>([]);
  React.useEffect(() => { api("/api/audit?limit=100").then((d) => setEntries(d.entries)).catch(() => {}); }, []);
  return (
    <div className="space-y-5">
      <SectionTitle title="Compliance & Audit Logs" subtitle="Append-only record of every decision, approval, rejection, risk event and config change. Entries are never updated or deleted by the application." />
      <Card><CardContent className="pt-4">
        <Table>
          <TableHeader><TableRow><TableHead>Time</TableHead><TableHead>Actor</TableHead><TableHead>Action</TableHead><TableHead>Entity</TableHead><TableHead>Summary</TableHead></TableRow></TableHeader>
          <TableBody>
            {entries.map((e) => (
              <TableRow key={e.id}>
                <TableCell className="text-xs whitespace-nowrap">{fmt.time(e.ts)}</TableCell>
                <TableCell className="text-xs"><Badge variant="outline" className="text-[10px]">{e.actor}</Badge></TableCell>
                <TableCell className="text-xs font-medium">{e.action}</TableCell>
                <TableCell className="text-xs text-muted-foreground">{e.entity}{e.entityId ? ` · ${e.entityId.slice(0, 10)}` : ""}</TableCell>
                <TableCell className="text-xs">{e.summary}</TableCell>
              </TableRow>
            ))}
            {!entries.length && <TableRow><TableCell colSpan={5} className="text-center text-sm text-muted-foreground py-6">Audit trail empty.</TableCell></TableRow>}
          </TableBody>
        </Table>
      </CardContent></Card>
      <Card><CardHeader className="pb-2"><CardTitle className="text-sm">Operator disclaimers (rendered per COMPLIANCE_CHECKLIST.md §3)</CardTitle></CardHeader>
        <CardContent className="text-xs text-muted-foreground space-y-2 leading-relaxed">
          <p><b>Research-educational:</b> outputs are generated by automated AI research tools for informational and educational purposes only, for the personal use of the single operator. Not investment advice, not a SEBI-registered Research Analyst report, not a solicitation. Consult a SEBI-registered intermediary before acting.</p>
          <p><b>Mock data:</b> values labeled MOCK are synthetic test data — never for live decisions.</p>
          <p><b>Unofficial data:</b> values labeled UNOFFICIAL come from Yahoo Finance — not licensed from NSE/BSE; never redistributed; never used for orders.</p>
          <p><b>Simulated execution:</b> paper fills, P&L and metrics are produced by a local simulation model and do not reflect real fills, liquidity or constraints.</p>
          <p><b>Risk disclosure:</b> nothing guarantees returns. Trading involves substantial risk; index derivatives carry ₹15 lakh+ contract values. Past performance — simulated or real — is not indicative of future results.</p>
          <p><b>Live trading:</b> disabled in code until the SEBI/broker algo checklist is completed (static IP, UCC+Algo-ID tagging, broker approval, ≤10 OPS, kill switch).</p>
        </CardContent>
      </Card>
    </div>
  );
}

export function EventCalendar() {
  const [events, setEvents] = React.useState<any[]>([]);
  React.useEffect(() => { api("/api/events").then((d) => setEvents(d.events)).catch(() => {}); }, []);
  const impactCls = (i: string) => i === "HIGH" ? "text-rose-600" : i === "MEDIUM" ? "text-amber-600" : "text-muted-foreground";
  return (
    <div className="space-y-5">
      <SectionTitle title="Economic Event Calendar" subtitle="Feature 6-lite: RBI policy, inflation prints, GDP, expiries and earnings windows with gap-risk flags. New entries are restricted inside the high-impact window (configurable in Risk)." right={<Badge variant="outline" className="text-[10px]"><CalendarDays className="h-3 w-3 mr-1" />MOCK source</Badge>} />
      <Card><CardContent className="pt-4">
        <Table>
          <TableHeader><TableRow><TableHead>When</TableHead><TableHead>Event</TableHead><TableHead>Category</TableHead><TableHead>Impact</TableHead><TableHead>Sectors</TableHead><TableHead>Gap risk</TableHead></TableRow></TableHeader>
          <TableBody>
            {events.map((e) => (
              <TableRow key={e.id}>
                <TableCell className="text-xs whitespace-nowrap">{fmt.time(e.eventDate)}<div className="text-[10px] text-muted-foreground">{e.hoursAway >= 0 ? `in ${e.hoursAway}h` : `${-e.hoursAway}h ago`}</div></TableCell>
                <TableCell className="text-sm">{e.title}</TableCell>
                <TableCell className="text-xs">{e.category}</TableCell>
                <TableCell className={`text-xs font-bold ${impactCls(e.impact)}`}>{e.impact}</TableCell>
                <TableCell className="text-xs text-muted-foreground">{e.affectedSectors.join(", ")}</TableCell>
                <TableCell className="text-xs text-muted-foreground">{e.gapRiskNote ?? "—"}</TableCell>
              </TableRow>
            ))}
            {!events.length && <TableRow><TableCell colSpan={6} className="text-center text-sm text-muted-foreground py-6">No upcoming events seeded.</TableCell></TableRow>}
          </TableBody>
        </Table>
      </CardContent></Card>
      <NoticeBox>Never assume an event's market impact can be predicted with certainty — the calendar is a risk-awareness tool, not a forecast.</NoticeBox>
    </div>
  );
}

type RecoveryStatus = {
  email: { verified: boolean; masked: string | null; candidateConfigured: boolean };
  telegram: { verified: boolean; chatIdMasked: string | null; configured: boolean };
  emailSmtpConfigured: boolean;
  preferredChannel?: string | null;
};

type RecoveryConfigStatus = {
  smtp: { host: string | null; port: number | null; user: string | null; from: string | null; passwordConfigured: boolean; configured: boolean };
  telegram: { publicUrl: string | null; ownerChatId: string | null; botTokenConfigured: boolean; webhookSecretConfigured: boolean; configured: boolean };
};

function RecoveryDeliveryConfig() {
  const [config, setConfig] = React.useState<RecoveryConfigStatus | null>(null);
  const [smtp, setSmtp] = React.useState({ host: "", port: "587", user: "", password: "", from: "" });
  const [telegram, setTelegram] = React.useState({ token: "", webhookSecret: "", publicUrl: "", ownerChatId: "" });
  const [busy, setBusy] = React.useState(false);
  const { toast } = useToast();

  const load = React.useCallback(async () => {
    const current = await api<RecoveryConfigStatus>("/api/auth/recovery/config");
    setConfig(current);
    setSmtp((value) => ({
      ...value,
      host: current.smtp.host ?? "",
      port: String(current.smtp.port ?? 587),
      user: current.smtp.user ?? "",
      from: current.smtp.from ?? "",
    }));
    setTelegram((value) => ({
      ...value,
      publicUrl: current.telegram.publicUrl ?? "",
      ownerChatId: current.telegram.ownerChatId ?? "",
    }));
  }, []);

  React.useEffect(() => {
    queueMicrotask(() => {
      void load().catch((error: unknown) => {
        toast({ title: "Could not load delivery configuration", description: error instanceof Error ? error.message : "Request failed", variant: "destructive" as any });
      });
    });
  }, [load, toast]);

  const saveConfig = async (body: Record<string, unknown>, label: string) => {
    setBusy(true);
    try {
      const next = await api<RecoveryConfigStatus>("/api/auth/recovery/config", {
        method: "PATCH",
        body: JSON.stringify(body),
      });
      setConfig(next);
      if (body.clearSmtp) setSmtp({ host: "", port: "587", user: "", password: "", from: "" });
      if (body.clearTelegram) setTelegram({ token: "", webhookSecret: "", publicUrl: "", ownerChatId: "" });
      setSmtp((value) => ({ ...value, password: "" }));
      setTelegram((value) => ({ ...value, token: "", webhookSecret: "" }));
      toast({ title: label });
    } catch (error) {
      toast({ title: "Configuration was not saved", description: error instanceof Error ? error.message : "Request failed", variant: "destructive" as any });
    } finally {
      setBusy(false);
    }
  };

  if (!config) return <Loading rows={3} />;
  return (
    <Card>
      <CardHeader className="pb-2"><CardTitle className="text-sm flex items-center gap-2"><Settings2 className="h-4 w-4" /> Recovery delivery configuration</CardTitle></CardHeader>
      <CardContent className="grid gap-6 text-sm lg:grid-cols-2">
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="font-medium">Email SMTP <span className={config.smtp.configured ? "text-emerald-600" : "text-amber-600"}>· {config.smtp.configured ? "configured" : "not configured"}</span></div>
            {config.smtp.passwordConfigured && <span className="text-xs text-muted-foreground">Password saved (hidden)</span>}
          </div>
          <Input aria-label="SMTP host" placeholder="SMTP host" autoComplete="off" value={smtp.host} onChange={(event) => setSmtp({ ...smtp, host: event.target.value })} />
          <div className="grid grid-cols-2 gap-2">
            <Input aria-label="SMTP port" type="number" min={1} max={65535} placeholder="Port" value={smtp.port} onChange={(event) => setSmtp({ ...smtp, port: event.target.value })} />
            <Input aria-label="SMTP username" autoComplete="off" placeholder="SMTP username" value={smtp.user} onChange={(event) => setSmtp({ ...smtp, user: event.target.value })} />
          </div>
          <Input aria-label="SMTP sender address" type="email" placeholder="Sender email address" value={smtp.from} onChange={(event) => setSmtp({ ...smtp, from: event.target.value })} />
          <Input aria-label="SMTP password" type="password" autoComplete="new-password" placeholder={config.smtp.passwordConfigured ? "Leave blank to retain saved password" : "SMTP password"} value={smtp.password} onChange={(event) => setSmtp({ ...smtp, password: event.target.value })} />
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={busy} onClick={() => void saveConfig({
              emailSmtpHost: smtp.host,
              emailSmtpPort: Number(smtp.port),
              emailSmtpUser: smtp.user,
              emailSmtpPassword: smtp.password || undefined,
              emailFrom: smtp.from,
            }, "SMTP configuration saved encrypted")}>Save SMTP</Button>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => void saveConfig({ clearSmtp: true }, "SMTP configuration cleared")}>Clear SMTP</Button>
          </div>
        </section>

        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="font-medium">Telegram recovery bot <span className={config.telegram.configured ? "text-emerald-600" : "text-amber-600"}>· {config.telegram.configured ? "configured" : "not configured"}</span></div>
            {config.telegram.botTokenConfigured && <span className="text-xs text-muted-foreground">Secrets saved (hidden)</span>}
          </div>
          <Input aria-label="Telegram bot token" type="password" autoComplete="new-password" placeholder={config.telegram.botTokenConfigured ? "Leave blank to retain saved token" : "Bot token from BotFather"} value={telegram.token} onChange={(event) => setTelegram({ ...telegram, token: event.target.value })} />
          <Input aria-label="Telegram webhook secret" type="password" autoComplete="new-password" placeholder={config.telegram.webhookSecretConfigured ? "Leave blank to retain saved secret" : "32+ character webhook secret"} value={telegram.webhookSecret} onChange={(event) => setTelegram({ ...telegram, webhookSecret: event.target.value })} />
          <Input aria-label="Public recovery URL" type="url" placeholder="https://your-domain.example" value={telegram.publicUrl} onChange={(event) => setTelegram({ ...telegram, publicUrl: event.target.value })} />
          <Input aria-label="Telegram owner chat ID (optional)" inputMode="numeric" placeholder="Owner chat ID (optional)" value={telegram.ownerChatId} onChange={(event) => setTelegram({ ...telegram, ownerChatId: event.target.value })} />
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={busy} onClick={() => void saveConfig({
              telegramBotToken: telegram.token || undefined,
              telegramWebhookSecret: telegram.webhookSecret || undefined,
              ownerRecoveryPublicUrl: telegram.publicUrl,
              telegramOwnerChatId: telegram.ownerChatId || undefined,
            }, "Telegram configuration saved encrypted")}>Save Telegram</Button>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => void saveConfig({ clearTelegram: true }, "Telegram configuration cleared")}>Clear Telegram</Button>
          </div>
        </section>
        <p className="text-xs leading-5 text-muted-foreground lg:col-span-2">
          Provider secrets are encrypted at rest with AES-256-GCM and never returned by the API. Keep AUTH_SESSION_SECRET stable; changing it makes saved credentials unreadable. Email and Telegram recovery remain unavailable until each provider is complete and the recovery contact is verified.
        </p>
      </CardContent>
    </Card>
  );
}

type OwnerSettingsState = {
  owner: { ownerName: string | null; email: string | null; username: string | null; preferredRecoveryChannel: string | null };
  security: { sessionIdleHours: number; sessionAbsoluteDays: number };
};

type OwnerSession = {
  id: string;
  current: boolean;
  rememberMe: boolean;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  userAgent: string | null;
  ip: string | null;
};

function OwnerAccountSettings() {
  const [settings, setSettings] = React.useState<OwnerSettingsState | null>(null);
  const [sessions, setSessions] = React.useState<OwnerSession[] | null>(null);
  const [profile, setProfile] = React.useState({ ownerName: "", email: "", username: "", recoveryMethod: "EMAIL", idleHours: "168", absoluteDays: "30" });
  const [busy, setBusy] = React.useState(false);
  const { toast } = useToast();
  const load = React.useCallback(async () => {
    const [result, sessionResult] = await Promise.all([
      api<OwnerSettingsState>("/api/auth/owner-settings"),
      api<{ sessions: OwnerSession[] }>("/api/auth/sessions"),
    ]);
    setSettings(result);
    setSessions(sessionResult.sessions);
    setProfile({
      ownerName: result.owner.ownerName ?? "",
      email: result.owner.email ?? "",
      username: result.owner.username ?? "",
      recoveryMethod: result.owner.preferredRecoveryChannel ?? "EMAIL",
      idleHours: String(result.security.sessionIdleHours),
      absoluteDays: String(result.security.sessionAbsoluteDays),
    });
  }, []);
  React.useEffect(() => {
    queueMicrotask(() => {
      void load().catch((error: unknown) => {
        toast({ title: "Could not load owner settings", description: error instanceof Error ? error.message : "Request failed", variant: "destructive" as any });
      });
    });
  }, [load, toast]);
  const save = async () => {
    setBusy(true);
    try {
      await api("/api/auth/owner-settings", {
        method: "PATCH",
        body: JSON.stringify({
          ownerName: profile.ownerName,
          email: profile.email,
          username: profile.username,
          recoveryMethod: profile.recoveryMethod,
          sessionIdleHours: Number(profile.idleHours),
          sessionAbsoluteDays: Number(profile.absoluteDays),
        }),
      });
      await load();
      toast({ title: "Owner and session settings saved" });
    } catch (error) {
      toast({ title: "Owner settings were not saved", description: error instanceof Error ? error.message : "Request failed", variant: "destructive" as any });
    } finally {
      setBusy(false);
    }
  };
  const revokeOtherSessions = async () => {
    setBusy(true);
    try {
      const result = await api<{ revoked: number }>("/api/auth/sessions", { method: "DELETE" });
      await load();
      toast({ title: "Other sessions revoked", description: `${result.revoked} session(s) signed out.` });
    } catch (error) {
      toast({ title: "Could not revoke sessions", description: error instanceof Error ? error.message : "Request failed", variant: "destructive" as any });
    } finally {
      setBusy(false);
    }
  };
  if (!settings || !sessions) return <Loading rows={2} />;
  return (
    <Card>
      <CardHeader className="pb-2"><CardTitle className="text-sm flex items-center gap-2"><ShieldCheck className="h-4 w-4" /> Owner account &amp; session policy</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Input aria-label="Owner name" placeholder="Owner name" maxLength={100} value={profile.ownerName} onChange={(event) => setProfile({ ...profile, ownerName: event.target.value })} />
          <Input aria-label="Owner email" type="email" placeholder="Owner email" value={profile.email} onChange={(event) => setProfile({ ...profile, email: event.target.value })} />
          <Input aria-label="Owner username" placeholder="Owner username" minLength={3} maxLength={32} value={profile.username} onChange={(event) => setProfile({ ...profile, username: event.target.value })} />
          <select aria-label="Preferred recovery method" value={profile.recoveryMethod} onChange={(event) => setProfile({ ...profile, recoveryMethod: event.target.value })} className="h-10 rounded-md border bg-background px-3 text-sm">
            <option value="EMAIL">Preferred: Email OTP</option>
            <option value="TELEGRAM">Preferred: Telegram OTP</option>
          </select>
          <label className="space-y-1 text-xs text-muted-foreground">Session idle limit (hours)<Input type="number" min={1} max={168} value={profile.idleHours} onChange={(event) => setProfile({ ...profile, idleHours: event.target.value })} /></label>
          <label className="space-y-1 text-xs text-muted-foreground">Absolute session limit (days)<Input type="number" min={1} max={30} value={profile.absoluteDays} onChange={(event) => setProfile({ ...profile, absoluteDays: event.target.value })} /></label>
        </div>
        <p className="text-xs text-muted-foreground">Changing the owner email clears its previous verification; verify the new address again before email recovery. Non-remembered sessions expire after 12 hours.</p>
        <Button size="sm" disabled={busy} onClick={save}>{busy ? "Saving…" : "Save owner settings"}</Button>
        <div className="space-y-2 border-t pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-medium">Active sessions <span className="text-xs text-muted-foreground">({sessions.length})</span></div>
            {sessions.some((session) => !session.current) && <Button size="sm" variant="outline" disabled={busy} onClick={() => void revokeOtherSessions()}>Revoke other sessions</Button>}
          </div>
          {sessions.map((session) => (
            <div key={session.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2 text-xs">
              <div className="min-w-0">
                <div className="truncate font-medium">{session.userAgent || "Unknown device"} {session.ip ? `· ${session.ip}` : ""}</div>
                <div className="text-muted-foreground">Last active {new Date(session.lastSeenAt).toLocaleString()} · expires {new Date(session.expiresAt).toLocaleString()}</div>
              </div>
              <Badge variant={session.current ? "default" : "outline"}>{session.current ? "Current" : session.rememberMe ? "Remembered" : "Temporary"}</Badge>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

function RecoveryMethods() {
  const [status, setStatus] = React.useState<RecoveryStatus | null>(null);
  const [email, setEmail] = React.useState("");
  const [emailChallengeId, setEmailChallengeId] = React.useState("");
  const [emailCode, setEmailCode] = React.useState("");
  const [botLink, setBotLink] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const { toast } = useToast();

  const load = React.useCallback(async () => {
    setStatus(await api<RecoveryStatus>("/api/auth/recovery/settings"));
  }, []);

  React.useEffect(() => {
    queueMicrotask(() => {
      void load().catch((error: unknown) => {
        toast({ title: "Could not load recovery settings", description: error instanceof Error ? error.message : "Request failed", variant: "destructive" as any });
      });
    });
  }, [load, toast]);

  const post = async <T,>(body: Record<string, unknown>) =>
    api<T>("/api/auth/recovery/settings", { method: "POST", body: JSON.stringify(body) });

  const requestEmail = async () => {
    setBusy(true);
    try {
      const result = await post<{ challengeId: string }>({ action: "email_request", email });
      setEmailChallengeId(result.challengeId);
      toast({ title: "Verification email sent", description: "Check the destination inbox. The code expires in five minutes." });
    } catch (error) {
      toast({ title: "Email verification could not be sent", description: error instanceof Error ? error.message : "Request failed", variant: "destructive" as any });
    } finally {
      setBusy(false);
    }
  };

  const verifyEmail = async () => {
    setBusy(true);
    try {
      await post({ action: "email_verify", challengeId: emailChallengeId, code: emailCode });
      setEmailChallengeId("");
      setEmailCode("");
      await load();
      toast({ title: "Recovery email verified" });
    } catch (error) {
      toast({ title: "Email code was not accepted", description: error instanceof Error ? error.message : "Request failed", variant: "destructive" as any });
    } finally {
      setBusy(false);
    }
  };

  const checkSmtp = async () => {
    setBusy(true);
    try {
      await post({ action: "email_health" });
      toast({ title: "SMTP connection verified", description: "The server can authenticate with the configured SMTP service." });
    } catch (error) {
      toast({ title: "SMTP is unavailable", description: error instanceof Error ? error.message : "Request failed", variant: "destructive" as any });
    } finally {
      setBusy(false);
    }
  };

  const pairTelegram = async () => {
    setBusy(true);
    try {
      const result = await post<{ botLink: string }>({ action: "telegram_pair" });
      setBotLink(result.botLink);
      toast({ title: "Pairing challenge created", description: "Open the bot link and press Start before the challenge expires." });
    } catch (error) {
      toast({ title: "Telegram pairing could not start", description: error instanceof Error ? error.message : "Request failed", variant: "destructive" as any });
    } finally {
      setBusy(false);
    }
  };

  if (!status) return <Loading rows={2} />;
  return (
    <Card>
      <CardHeader className="pb-2"><CardTitle className="text-sm flex items-center gap-2"><ShieldCheck className="h-4 w-4" /> Recovery Methods</CardTitle></CardHeader>
      <CardContent className="space-y-5 text-sm">
        {status.preferredChannel && <p className="text-xs text-muted-foreground">Preferred recovery: {status.preferredChannel === "TELEGRAM" ? "Telegram OTP" : "Email OTP"}</p>}
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="font-medium">Email OTP</div>
              <div className="text-xs text-muted-foreground">
                {status.email.verified ? `Verified: ${status.email.masked}` : "No verified recovery email"}
                {!status.emailSmtpConfigured && " · SMTP is not configured"}
              </div>
            </div>
            <Button size="sm" variant="outline" onClick={checkSmtp} disabled={busy}>Test SMTP</Button>
          </div>
          <div className="flex flex-wrap gap-2">
            <Input type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="owner@example.com" aria-label="Recovery email address" className="min-w-56 flex-1" />
            <Button size="sm" onClick={requestEmail} disabled={busy || !email.trim()}>Send verification code</Button>
          </div>
          {emailChallengeId && (
            <div className="flex flex-wrap gap-2">
              <Input inputMode="numeric" autoComplete="one-time-code" maxLength={8} value={emailCode} onChange={(event) => setEmailCode(event.target.value.replace(/\D/g, "").slice(0, 8))} placeholder="8-digit code" aria-label="Email verification code" className="max-w-48" />
              <Button size="sm" variant="outline" onClick={verifyEmail} disabled={busy || emailCode.length !== 8}>Verify email</Button>
            </div>
          )}
        </section>
        <section className="space-y-3 border-t pt-4">
          <div>
            <div className="font-medium">Telegram Bot OTP</div>
            <div className="text-xs text-muted-foreground">
              {status.telegram.verified ? `Verified private chat: ${status.telegram.chatIdMasked}` : "No verified Telegram chat"}
              {!status.telegram.configured && " · Recovery bot/webhook configuration is incomplete"}
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            Create a dedicated bot with @BotFather, configure its token and the public HTTPS webhook, then create a pairing challenge. Open the generated bot link and press Start; only the private chat that completes the challenge is bound.
          </p>
          <Button size="sm" variant="outline" onClick={pairTelegram} disabled={busy}>Generate pairing link</Button>
          {botLink && <p className="break-all text-xs"><a className="text-primary underline" href={botLink} target="_blank" rel="noreferrer">Open Telegram pairing link</a></p>}
        </section>
      </CardContent>
    </Card>
  );
}

export function Settings() {
  const [data, setData] = React.useState<any>(null);
  const [provider, setProvider] = React.useState("zai");
  const [yahoo, setYahoo] = React.useState(true);
  const [testing, setTesting] = React.useState(false);
  const { toast } = useToast();
  const load = React.useCallback(async () => {
    try {
      const d = await api("/api/settings");
      setData(d);
      setProvider(d.settings.llm_provider ?? "zai");
      setYahoo(d.settings.yahoo_enabled === "true");
    } catch {}
  }, []);
  React.useEffect(() => { queueMicrotask(() => { void load(); }) }, [load]);
  const save = async () => {
    try {
      await api("/api/settings", { method: "PUT", body: JSON.stringify({ llm_provider: provider, yahoo_enabled: yahoo }) });
      toast({ title: "Settings saved", description: `LLM provider: ${provider}. Applied to the next committee run.` });
      await load();
    } catch (e: any) { toast({ title: "Error", description: e.message, variant: "destructive" as any }); }
  };
  // Real server-side probe: makes an actual call through the provider selected
  // in the dropdown (without persisting the selection) and reports the honest
  // result — success is never fabricated.
  const testConnection = async () => {
    setTesting(true);
    try {
      const res = await api("/api/settings", { method: "POST", body: JSON.stringify({ action: "test_llm", llm_provider: provider }) });
      if (res.ok) {
        toast({ title: `${res.provider}: connection OK`, description: `${res.model ?? ""} · ${res.latencyMs}ms · ${res.sample ?? ""}`.slice(0, 180) });
      } else {
        toast({ title: `${res.provider}: test FAILED`, description: `${res.code ?? ""} — ${res.detail ?? ""}`.slice(0, 220), variant: "destructive" as any });
      }
      await load();
    } catch (e: any) { toast({ title: "Test failed", description: e.message, variant: "destructive" as any }); }
    setTesting(false);
  };
  if (!data) return <div className="space-y-4"><SectionTitle title="Settings & API Integrations" /><Loading rows={4} /></div>;
  const nv = data.llm?.providers?.nvidia;
  const oll = data.llm?.providers?.ollama;
  return (
    <div className="space-y-5">
      <SectionTitle title="Settings & API Integrations" subtitle="Owner identity, recovery delivery and integration state. Recovery provider secrets are encrypted at rest; NVIDIA and broker adapters continue to read server-side environment variables only." />
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm flex items-center gap-2"><ShieldCheck className="h-4 w-4" /> Security &amp; owner session</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground">
          <span className="max-w-2xl">
            Server-enforced owner session: every page and protected API requires a signed, revocable session cookie.
            Sign-in attempts are rate-limited and every login, logout and password change is written to the audit trail.
          </span>
          <SignOut />
        </CardContent>
      </Card>
      <OwnerAccountSettings />
      <RecoveryDeliveryConfig />
      <RecoveryMethods />
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm flex items-center gap-2"><Settings2 className="h-4 w-4" /> Committee LLM provider</CardTitle></CardHeader>
        <CardContent className="space-y-4 text-sm">
          <div className="flex items-center gap-3">
            <select value={provider} onChange={(e) => setProvider(e.target.value)} className="h-9 rounded-md border bg-background px-3 text-sm">
              <option value="zai">Z.ai GLM (cloud, default)</option>
              <option value="nvidia">NVIDIA NIM — Nemotron (cloud — requires NVIDIA_API_KEY)</option>
              <option value="ollama">Ollama (local — requires OLLAMA_URL)</option>
              <option value="none">None (deterministic templates only)</option>
            </select>
            <Button variant="outline" size="sm" onClick={testConnection} disabled={testing}>{testing ? "Testing…" : "Test connection"}</Button>
            <span className="text-xs text-muted-foreground">Breaker: {data.llm.breakerOpen ? "OPEN (cooling down)" : "closed"} · failures {data.llm.consecutiveFailures}</span>
          </div>
          <p className="text-xs text-muted-foreground">Hybrid design: analysts always run deterministic checks; the LLM only writes debate narratives under strict JSON + grounding rules. If the LLM fails or is disabled, the committee falls back to evidence templates — research never stops, and every message is labelled LLM or TEMPLATE honestly.</p>
          <div className="grid gap-2 rounded-md border bg-muted/30 p-3 text-xs">
            <div className="flex items-center gap-2">
              <span className="font-medium">NVIDIA NIM</span>
              <span className={nv?.configured ? "text-emerald-600" : "text-amber-600"}>{nv?.configured ? "API key configured" : "API key missing (set NVIDIA_API_KEY in server .env)"}</span>
            </div>
            <div className="text-muted-foreground">Model: <code>{nv?.model ?? "—"}</code> · timeout {nv?.timeoutMs ? `${Math.round(nv.timeoutMs / 1000)}s` : "—"} · retries {nv?.maxRetries ?? "—"} · {nv?.lastStatus ? `last call: ${nv.lastStatus}${nv.lastErrorCode ? ` (${nv.lastErrorCode})` : ""}${nv.lastLatencyMs != null ? ` · ${nv.lastLatencyMs}ms` : ""}` : "no calls yet"}</div>
            {nv?.lastError && <div className="text-rose-600">{nv.lastError}</div>}
            <div className="flex items-center gap-2 pt-1 border-t">
              <span className="font-medium">Ollama</span>
              <span className="text-muted-foreground">{oll ? `${oll.url} · ${oll.model}` : "—"}</span>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <Switch checked={yahoo} onCheckedChange={setYahoo} />
            <span>Allow UNOFFICIAL Yahoo quotes (informational; never used for orders/valuation)</span>
          </div>
          <Button size="sm" onClick={save}>Save settings</Button>
        </CardContent>
      </Card>
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm">Broker API integrations (adapters coded, inert without credentials)</CardTitle></CardHeader>
        <CardContent className="text-xs space-y-2 text-muted-foreground">
          <div><b className="text-foreground">Zerodha Kite Connect</b> — KITE_API_KEY / KITE_API_SECRET env; WebSocket + historical (subscription required).</div>
          <div><b className="text-foreground">Angel One SmartAPI</b> — ANGEL_API_KEY / ANGEL_CLIENT_CODE / ANGEL_PIN env; free tier; static-IP rules apply.</div>
          <div><b className="text-foreground">Upstox</b> — UPSTOX_API_KEY / UPSTOX_SECRET env.</div>
          <p className="pt-1">Secrets live in <code>.env</code> only (never committed). Live order placement stays <b>disabled in code</b> until the SEBI algo checklist is complete — see Compliance & Audit.</p>
        </CardContent>
      </Card>
      <NoticeBox>{data.liveTrading.note}</NoticeBox>
    </div>
  );
}
