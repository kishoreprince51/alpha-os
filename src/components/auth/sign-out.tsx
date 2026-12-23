"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Ends the owner session server-side (revokes the DB row) and returns to /login. */
export function SignOut() {
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  async function signOut() {
    if (busy) return;
    setBusy(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } catch {
      /* clearing the cookie happened server-side or the session is already gone */
    }
    router.replace("/login");
    router.refresh();
  }
  return (
    <Button variant="outline" size="sm" onClick={signOut} disabled={busy}>
      <LogOut className="mr-2 h-4 w-4" />
      {busy ? "Signing out…" : "Sign out"}
    </Button>
  );
}
