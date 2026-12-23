import { NextResponse } from "next/server";
import { RecoveryServiceError, trustedRecoveryIp, verifyPasswordRecoveryOtp } from "@/lib/auth/recovery-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: "BAD_REQUEST", detail: "Invalid request" }, { status: 400 });
  }
  if (typeof body.challengeId !== "string" || !/^[A-Za-z0-9_-]{16,64}$/.test(body.challengeId)) {
    return NextResponse.json({ ok: false, error: "OTP_INVALID", detail: "The code is invalid, expired, or already used" }, { status: 400 });
  }
  if (typeof body.code !== "string" || !/^\d{8}$/.test(body.code.trim())) {
    return NextResponse.json({ ok: false, error: "OTP_INVALID", detail: "The code is invalid, expired, or already used" }, { status: 400 });
  }

  try {
    const result = await verifyPasswordRecoveryOtp(
      body.challengeId,
      body.code.trim(),
      trustedRecoveryIp(req.headers),
    );
    return NextResponse.json({ ok: true, data: result }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    if (error instanceof RecoveryServiceError) {
      const rateLimited = error.code === "OTP_RATE_LIMITED";
      return NextResponse.json(
        { ok: false, error: rateLimited ? error.code : "OTP_INVALID", detail: rateLimited ? error.message : "The code is invalid, expired, or already used" },
        { status: rateLimited ? 429 : 400, headers: { "cache-control": "no-store" } },
      );
    }
    console.error("[auth-recovery] OTP verification could not be processed");
    return NextResponse.json(
      { ok: false, error: "RECOVERY_UNAVAILABLE", detail: "Password recovery is temporarily unavailable" },
      { status: 503, headers: { "cache-control": "no-store" } },
    );
  }
}
