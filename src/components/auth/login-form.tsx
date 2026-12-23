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

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <Card className="w-full max-w-md">
        <CardHeader className="space-y-2">
          <div className="flex items-center gap-2 text-primary">
            <ShieldCheck className="h-5 w-5" />
            <span className="text-xs font-medium uppercase tracking-wider">Owner access</span>
          </div>
          <CardTitle className="text-2xl">
            {setupRequired ? "Create the owner account" : "Sign in to Project Alpha"}
          </CardTitle>
          <CardDescription>
            {setupRequired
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

          <form onSubmit={handleSubmit} className="space-y-4">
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
          </form>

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
