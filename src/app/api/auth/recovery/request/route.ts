import { NextResponse } from "next/server";
import { requestPasswordRecoveryOtp, RecoveryServiceError, trustedRecoveryIp } from "@/lib/auth/recovery-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function response(data: Record<string, unknown>, status: number) {
  return NextResponse.json({ ok: true, data }, { status, headers: { "cache-control": "no-store" } });
}

export async function POST(req: Request) {
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: "BAD_REQUEST", detail: "Invalid request" }, { status: 400 });
  }

  const channel = body.channel;
  if (channel !== "EMAIL" && channel !== "TELEGRAM") {
    return NextResponse.json({ ok: false, error: "BAD_REQUEST", detail: "Choose a recovery method" }, { status: 422 });
  }
  if (typeof body.identifier !== "string" || !body.identifier.trim() || body.identifier.length > 320) {
    return NextResponse.json({ ok: false, error: "BAD_REQUEST", detail: "Invalid account identifier" }, { status: 422 });
  }

  try {
    const result = await requestPasswordRecoveryOtp(channel, trustedRecoveryIp(req.headers), body.identifier);
    return response({
      accepted: true,
      challengeId: result.challengeId,
      message: "If a verified method is available and delivery succeeds, a code will be sent.",
    }, 202);
  } catch (error) {
    if (error instanceof RecoveryServiceError && error.code === "RECOVERY_SECRET_UNAVAILABLE") {
      return NextResponse.json(
        { ok: false, error: "RECOVERY_UNAVAILABLE", detail: "Password recovery is temporarily unavailable" },
        { status: 503, headers: { "cache-control": "no-store" } },
      );
    }
    console.error("[auth-recovery] request could not be processed");
    return NextResponse.json(
      { ok: false, error: "RECOVERY_UNAVAILABLE", detail: "Password recovery is temporarily unavailable" },
      { status: 503, headers: { "cache-control": "no-store" } },
    );
  }
}
