import { NextResponse } from "next/server";
import { RecoveryServiceError, completePasswordRecovery, trustedRecoveryIp } from "@/lib/auth/recovery-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: "BAD_REQUEST", detail: "Invalid request" }, { status: 400 });
  }
  if (
    typeof body.challengeId !== "string"
    || !/^[A-Za-z0-9_-]{16,64}$/.test(body.challengeId)
    || typeof body.resetToken !== "string"
    || !/^[A-Za-z0-9_-]{40,64}$/.test(body.resetToken)
    || typeof body.newPassword !== "string"
    || body.newPassword.length > 128
    || typeof body.confirmPassword !== "string"
  ) {
    return NextResponse.json({ ok: false, error: "BAD_REQUEST", detail: "Invalid recovery request" }, { status: 422 });
  }

  try {
    const result = await completePasswordRecovery({
      challengeId: body.challengeId,
      resetToken: body.resetToken,
      newPassword: body.newPassword,
      confirmPassword: body.confirmPassword,
      ip: trustedRecoveryIp(req.headers),
    });
    return NextResponse.json({ ok: true, data: { changed: true, revokedSessions: result.revokedSessions } }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    if (error instanceof RecoveryServiceError) {
      return NextResponse.json(
        { ok: false, error: error.code, detail: error.message },
        { status: error.code === "WEAK_PASSWORD" ? 422 : error.code === "PASSWORD_MISMATCH" ? 422 : 400, headers: { "cache-control": "no-store" } },
      );
    }
    console.error("[auth-recovery] password reset could not be processed");
    return NextResponse.json(
      { ok: false, error: "RECOVERY_UNAVAILABLE", detail: "Password recovery is temporarily unavailable" },
      { status: 503, headers: { "cache-control": "no-store" } },
    );
  }
}
