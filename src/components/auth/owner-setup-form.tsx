"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Eye, EyeOff, KeyRound, ShieldCheck, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Props = { setupConfigured: boolean; dbError: string | null };

function passwordStrength(password: string): number {
  let score = 0;
  if (password.length >= 12) score += 1;
  if (password.length >= 16) score += 1;
  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) score += 1;
  if (/\d/.test(password)) score += 1;
  if (/[^A-Za-z0-9]/.test(password)) score += 1;
  return score;
}

export function OwnerSetupForm({ setupConfigured, dbError }: Props) {
  const router = useRouter();
  const [ownerName, setOwnerName] = useState("");
  const [email, setEmail] = useState("");
  const [username, setUsername] = useState("");
  const [setupToken, setSetupToken] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [recoveryMethod, setRecoveryMethod] = useState<"EMAIL" | "TELEGRAM">("EMAIL");
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(dbError);
  const [complete, setComplete] = useState(false);
  const strength = useMemo(() => passwordStrength(password), [password]);

  useEffect(() => {
    if (!complete) return;
    const timer = window.setTimeout(() => router.replace("/login"), 1600);
    return () => window.clearTimeout(timer);
  }, [complete, router]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !setupConfigured) return;
    setError(null);
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    if (strength < 3) {
      setError("Choose a stronger password using at least 3 character types.");
      return;
    }
    setBusy(true);
    try {
      const response = await fetch("/api/auth/setup", {
        method: "POST",
        headers: { "content-type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({ setupToken, ownerName, email, username, password, confirmPassword, recoveryMethod }),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok || !body?.ok) {
        setError(body?.detail || "Owner initialization failed. Check the configuration and try again.");
        setBusy(false);
        return;
      }
      setComplete(true);
    } catch {
      setError("Could not reach the server. Check that Alpha OS is running.");
      setBusy(false);
    }
  }

  return (
    <main className="relative isolate flex min-h-screen items-center justify-center overflow-hidden bg-[#060b14] px-4 py-10 text-slate-100">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10">
        <div className="absolute -left-28 top-[-8rem] size-[28rem] animate-pulse rounded-full bg-cyan-500/10 blur-[100px] motion-reduce:animate-none" />
        <div className="absolute -right-28 bottom-[-10rem] size-[32rem] rounded-full bg-emerald-400/10 blur-[110px]" />
        <div className="absolute inset-0 bg-[linear-gradient(rgba(148,163,184,0.04)_1px,transparent_1px),linear-gradient(90deg,rgba(148,163,184,0.04)_1px,transparent_1px)] bg-[size:52px_52px] [mask-image:linear-gradient(to_bottom,black,transparent_88%)]" />
      </div>

      <section className="w-full max-w-2xl rounded-3xl border border-white/10 bg-slate-950/70 p-6 shadow-[0_30px_100px_rgba(0,0,0,0.55)] backdrop-blur-xl sm:p-10">
        <div className="mb-8 flex items-start justify-between gap-4">
          <div>
            <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-cyan-300/20 bg-cyan-300/5 px-3 py-1 text-xs font-semibold uppercase tracking-[0.2em] text-cyan-200">
              <ShieldCheck className="size-4" /> Alpha OS · First run
            </div>
            <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Initialize owner access</h1>
            <p className="mt-3 max-w-xl text-sm leading-6 text-slate-400">
              Establish the single owner identity that protects this workspace. Public registration locks permanently after this step.
            </p>
          </div>
          <div className="hidden rounded-2xl border border-emerald-300/15 bg-emerald-300/5 p-3 text-emerald-200 sm:block">
            <KeyRound className="size-6" />
          </div>
        </div>

        {complete ? (
          <div role="status" className="rounded-2xl border border-emerald-300/25 bg-emerald-300/10 p-6">
            <h2 className="text-xl font-semibold text-emerald-100">Owner initialized</h2>
            <p className="mt-2 text-sm text-emerald-100/75">Setup is now permanently locked. Redirecting you to sign in…</p>
          </div>
        ) : !setupConfigured ? (
          <div role="alert" className="rounded-2xl border border-amber-300/25 bg-amber-300/10 p-5 text-sm leading-6 text-amber-100">
            <h2 className="font-semibold">Operator setup is required</h2>
            <p className="mt-1">Set <code className="rounded bg-black/30 px-1.5 py-0.5">OWNER_SETUP_TOKEN</code> to a random value of at least 32 characters and configure <code className="rounded bg-black/30 px-1.5 py-0.5">AUTH_SESSION_SECRET</code> to at least 32 characters. Restart Alpha OS, then reload this page.</p>
            {dbError && <p className="mt-3 text-rose-200">{dbError}</p>}
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-5">
            <div className="grid gap-5 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="ownerName" className="text-slate-200">Owner name</Label>
                <Input id="ownerName" autoComplete="name" maxLength={100} required value={ownerName} onChange={(event) => setOwnerName(event.target.value)} className="border-white/10 bg-white/[0.04] text-slate-100 placeholder:text-slate-500" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="email" className="text-slate-200">Email address <span className="text-slate-500">(optional)</span></Label>
                <Input id="email" type="email" autoComplete="email" maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} className="border-white/10 bg-white/[0.04] text-slate-100 placeholder:text-slate-500" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="username" className="text-slate-200">Username</Label>
                <Input id="username" autoComplete="username" minLength={3} maxLength={32} pattern="[A-Za-z0-9][A-Za-z0-9._-]{2,31}" required value={username} onChange={(event) => setUsername(event.target.value)} className="border-white/10 bg-white/[0.04] text-slate-100 placeholder:text-slate-500" />
                <p className="text-xs text-slate-500">3–32 letters, numbers, dots, underscores, or hyphens.</p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="recoveryMethod" className="text-slate-200">Preferred recovery method</Label>
                <select id="recoveryMethod" value={recoveryMethod} onChange={(event) => setRecoveryMethod(event.target.value as "EMAIL" | "TELEGRAM")} className="h-10 w-full rounded-md border border-white/10 bg-slate-900 px-3 text-sm text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300/50">
                  <option value="EMAIL">Email OTP (verify after setup)</option>
                  <option value="TELEGRAM">Telegram OTP (configure after setup)</option>
                </select>
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="setupToken" className="text-slate-200">One-time operator authorization</Label>
              <Input id="setupToken" type="password" autoComplete="off" required value={setupToken} onChange={(event) => setSetupToken(event.target.value)} className="border-white/10 bg-white/[0.04] text-slate-100 placeholder:text-slate-500" />
              <p className="text-xs text-slate-500">This secret is checked only by the server and is never stored with the owner account.</p>
            </div>

            <div className="grid gap-5 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="password" className="text-slate-200">Password</Label>
                <div className="relative">
                  <Input id="password" type={visible ? "text" : "password"} autoComplete="new-password" minLength={12} maxLength={128} required value={password} onChange={(event) => setPassword(event.target.value)} className="border-white/10 bg-white/[0.04] pr-11 text-slate-100 placeholder:text-slate-500" />
                  <button type="button" onClick={() => setVisible((value) => !value)} aria-label={visible ? "Hide password" : "Show password"} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white">
                    {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </button>
                </div>
                <div aria-label={`Password strength ${strength} of 5`} className="flex gap-1.5 pt-1">
                  {Array.from({ length: 5 }, (_, index) => <span key={index} className={`h-1.5 flex-1 rounded-full ${index < strength ? strength < 3 ? "bg-rose-400" : strength < 4 ? "bg-amber-300" : "bg-emerald-300" : "bg-white/10"}`} />)}
                </div>
                <p className="text-xs text-slate-500">At least 12 characters and 3 of lowercase, uppercase, digits, symbols.</p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="confirmPassword" className="text-slate-200">Confirm password</Label>
                <Input id="confirmPassword" type={visible ? "text" : "password"} autoComplete="new-password" minLength={12} maxLength={128} required value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} className="border-white/10 bg-white/[0.04] text-slate-100 placeholder:text-slate-500" />
              </div>
            </div>

            {error && <p role="alert" className="rounded-lg border border-rose-300/20 bg-rose-400/10 px-3 py-2 text-sm text-rose-200">{error}</p>}

            <div className="flex flex-col gap-3 border-t border-white/10 pt-5 sm:flex-row sm:items-center sm:justify-between">
              <p className="flex items-center gap-2 text-xs text-slate-500"><UserRound className="size-4" /> First successful initialization wins atomically.</p>
              <Button type="submit" disabled={busy} className="h-11 bg-cyan-300 px-6 font-semibold text-slate-950 hover:bg-cyan-200">
                {busy ? "Initializing…" : <>Initialize owner <ArrowRight className="size-4" /></>}
              </Button>
            </div>
          </form>
        )}
      </section>
    </main>
  );
}
