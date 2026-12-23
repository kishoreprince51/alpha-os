"use client";

import { useState } from "react";
import { Eye, EyeOff, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

type Props = {
  setupRequired: boolean;
  nextPath: string;
  dbError: string | null;
};

export function LoginForm({ setupRequired, nextPath, dbError }: Props) {
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(dbError);
  const [recovering, setRecovering] = useState(false);
  const [recoveryStep, setRecoveryStep] = useState<"identifier" | "method" | "code" | "password" | "done">("identifier");
  const [identifier, setIdentifier] = useState("");
  const [recoveryChannel, setRecoveryChannel] = useState<"EMAIL" | "TELEGRAM">("EMAIL");
  const [challengeId, setChallengeId] = useState("");
  const [recoveryCode, setRecoveryCode] = useState("");
  const [resetToken, setResetToken] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError(null);

    if (setupRequired && password !== confirmPassword) {
      setError("Passwords do not match");
      return;
    }

    setBusy(true);
    try {
      const res = await fetch(setupRequired ? "/api/auth/setup" : "/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ password, confirmPassword }),
      });
      const body = await res.json().catch(() => null);
      if (res.ok && body?.ok) {
        window.location.assign(nextPath || "/");
        return;
      }
      setError(body?.detail || body?.error || "Sign-in failed");
      setBusy(false);
    } catch {
      setError("Could not reach the server — is it running?");
      setBusy(false);
    }
  }

  async function handleRecovery(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError(null);

    if (recoveryStep === "identifier") {
      if (!identifier.trim()) {
        setError("Enter the owner account identifier");
        return;
      }
      setRecoveryStep("method");
      return;
    }

    setBusy(true);
    try {
      if (recoveryStep === "method") {
        const response = await fetch("/api/auth/recovery/request", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ identifier, channel: recoveryChannel }),
        });
        const body = await response.json().catch(() => null);
        if (!response.ok || !body?.ok) throw new Error(body?.detail || "Could not request a recovery code");
        setChallengeId(body.data.challengeId);
        setRecoveryStep("code");
      } else if (recoveryStep === "code") {
        const response = await fetch("/api/auth/recovery/verify", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ challengeId, code: recoveryCode }),
        });
        const body = await response.json().catch(() => null);
        if (!response.ok || !body?.ok) throw new Error(body?.detail || "The code is invalid or expired");
        setResetToken(body.data.resetToken);
        setRecoveryStep("password");
      } else if (recoveryStep === "password") {
        const response = await fetch("/api/auth/recovery/reset", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            challengeId,
            resetToken,
            newPassword,
            confirmPassword: confirmNewPassword,
          }),
        });
        const body = await response.json().catch(() => null);
        if (!response.ok || !body?.ok) throw new Error(body?.detail || "Password reset failed");
        setRecoveryStep("done");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Password recovery failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <Card className="w-full max-w-md">
        <CardHeader className="space-y-2">
          <div className="flex items-center gap-2 text-primary">
            <ShieldCheck className="h-5 w-5" />
            <span className="text-xs font-medium uppercase tracking-wider">Owner access</span>
          </div>
          <CardTitle className="text-2xl">
            {recovering ? "Recover owner password" : setupRequired ? "Create the owner account" : "Sign in to Project Alpha"}
          </CardTitle>
          <CardDescription>
            {recovering
              ? "Recover access using a previously verified email or Telegram chat."
              : setupRequired
              ? "First run: choose the password that will protect this office. There is no default password — this step is required."
              : "This workspace holds your research, risk controls and paper-trading capital. Only the owner may open it."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {error && (
            <div
              role="alert"
              className="mb-4 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
            >
              {error}
            </div>
          )}

          {recovering ? (
            recoveryStep === "done" ? (
              <div className="space-y-4">
                <p role="status" className="text-sm text-emerald-600">Password updated. Existing sessions were revoked. Sign in with your new password.</p>
                <Button type="button" className="w-full" onClick={() => { setRecovering(false); setRecoveryStep("identifier"); setError(null); }}>Return to sign in</Button>
              </div>
            ) : (
              <form onSubmit={handleRecovery} className="space-y-4">
                {recoveryStep === "identifier" && (
                  <div className="space-y-2">
                    <Label htmlFor="recoveryIdentifier">Owner account identifier</Label>
                    <Input id="recoveryIdentifier" autoComplete="username" value={identifier} onChange={(event) => setIdentifier(event.target.value)} placeholder="owner" required disabled={busy} />
                    <p className="text-xs text-muted-foreground">This single-owner workspace uses <code>owner</code> as its account identifier.</p>
                  </div>
                )}
                {recoveryStep === "method" && (
                  <div className="space-y-3">
                    <Label htmlFor="recoveryChannel">Recovery channel</Label>
                    <select id="recoveryChannel" value={recoveryChannel} onChange={(event) => setRecoveryChannel(event.target.value as "EMAIL" | "TELEGRAM")} disabled={busy} className="h-9 w-full rounded-md border bg-background px-3 text-sm">
                      <option value="EMAIL">Email OTP</option>
                      <option value="TELEGRAM">Telegram bot OTP</option>
                    </select>
                    <p className="text-xs text-muted-foreground">To protect account privacy, this choice does not confirm whether it is enrolled. A code is delivered only to a verified, configured channel.</p>
                  </div>
                )}
                {recoveryStep === "code" && (
                  <div className="space-y-2">
                    <Label htmlFor="recoveryCode">Eight-digit recovery code</Label>
                    <Input id="recoveryCode" inputMode="numeric" autoComplete="one-time-code" value={recoveryCode} onChange={(event) => setRecoveryCode(event.target.value.replace(/\D/g, "").slice(0, 8))} placeholder="00000000" required minLength={8} maxLength={8} disabled={busy} />
                    <p className="text-xs text-muted-foreground">If the selected channel is verified, check its inbox or private bot chat. Codes expire after five minutes.</p>
                  </div>
                )}
                {recoveryStep === "password" && (
                  <>
                    <div className="space-y-2">
                      <Label htmlFor="newPassword">New password</Label>
                      <Input id="newPassword" type="password" autoComplete="new-password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} minLength={12} maxLength={128} required disabled={busy} />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="confirmNewPassword">Confirm new password</Label>
                      <Input id="confirmNewPassword" type="password" autoComplete="new-password" value={confirmNewPassword} onChange={(event) => setConfirmNewPassword(event.target.value)} minLength={12} maxLength={128} required disabled={busy} />
                    </div>
                    <p className="text-xs text-muted-foreground">Use at least 12 characters and 3 of lowercase, uppercase, digits, and symbols.</p>
                  </>
                )}
                <Button type="submit" className="w-full" disabled={busy || (recoveryStep === "code" && recoveryCode.length !== 8)}>
                  {busy ? "Working…" : recoveryStep === "identifier" ? "Continue" : recoveryStep === "method" ? "Request code" : recoveryStep === "code" ? "Verify code" : "Set new password"}
                </Button>
                <Button type="button" variant="ghost" className="w-full" disabled={busy} onClick={() => { setRecovering(false); setRecoveryStep("identifier"); setError(null); }}>Back to sign in</Button>
              </form>
            )
          ) : <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="password">Password</Label>
              <div className="relative">
                <Input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete={setupRequired ? "new-password" : "current-password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={setupRequired ? "At least 12 characters" : "Owner password"}
                  autoFocus
                  required
                  minLength={setupRequired ? 12 : 1}
                  maxLength={128}
                  disabled={busy}
                  className="pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  tabIndex={-1}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {setupRequired && (
              <div className="space-y-2">
                <Label htmlFor="confirmPassword">Confirm password</Label>
                <Input
                  id="confirmPassword"
                  type={showPassword ? "text" : "password"}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Repeat the password"
                  required
                  minLength={12}
                  maxLength={128}
                  disabled={busy}
                />
              </div>
            )}

            <Button type="submit" className="w-full" disabled={busy}>
              {busy ? "Working…" : setupRequired ? "Create account and sign in" : "Sign in"}
            </Button>
          </form>}

          {!setupRequired && !recovering && (
            <button type="button" className="mt-4 w-full text-sm text-primary underline-offset-4 hover:underline" onClick={() => { setRecovering(true); setRecoveryStep("identifier"); setError(null); }}>
              Forgot password?
            </button>
          )}

          <p className="mt-4 text-xs leading-relaxed text-muted-foreground">
            Owner-only, server-enforced session (HttpOnly cookie, SameSite, rate-limited sign-in).
            {setupRequired
              ? " Use at least 3 of: lowercase, uppercase, digits, symbols."
              : " Sessions expire after 7 days idle and are revoked on password change."}
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
