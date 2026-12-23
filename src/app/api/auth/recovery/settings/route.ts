import { ownerGuard } from "@/lib/auth";
import { ok, fail, handleError, readJson } from "@/lib/api";
import { checkEmailSmtp, prepareRecoveryTelegramWebhook } from "@/lib/auth/recovery-delivery";
import {
  beginTelegramPairing,
  getOwnerRecoveryStatus,
  RecoveryServiceError,
  requestEmailEnrollment,
  trustedRecoveryIp,
  verifyEmailEnrollment,
} from "@/lib/auth/recovery-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function serviceFailure(error: unknown) {
  if (!(error instanceof RecoveryServiceError)) return handleError(error);
  const status = error.code === "BAD_EMAIL" ? 422
    : error.code.includes("COOLDOWN") || error.code.includes("LIMIT") ? 429
      : error.code.includes("NOT_CONFIGURED") || error.code.includes("DELIVERY_FAILED") || error.code.startsWith("TELEGRAM_") ? 503
        : 400;
  return fail(error.code, error.message, status);
}

export async function GET() {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    return ok(await getOwnerRecoveryStatus("singleton"), { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return serviceFailure(error);
  }
}

export async function POST(req: Request) {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    const body = await readJson(req);
    const ip = trustedRecoveryIp(req.headers);

    if (body.action === "email_request") {
      const result = await requestEmailEnrollment("singleton", body.email, ip);
      return ok(result, { headers: { "cache-control": "no-store" } });
    }
    if (body.action === "email_verify") {
      if (typeof body.challengeId !== "string" || typeof body.code !== "string" || !/^\d{8}$/.test(body.code.trim())) {
        return fail("BAD_REQUEST", "Enter the 8-digit verification code", 422);
      }
      await verifyEmailEnrollment("singleton", body.challengeId, body.code.trim(), ip);
      return ok({ verified: true }, { headers: { "cache-control": "no-store" } });
    }
    if (body.action === "email_health") {
      const result = await checkEmailSmtp();
      if (!result.configured) return fail(result.code ?? "SMTP_NOT_CONFIGURED", "SMTP is not configured", 503);
      if (!result.healthy) return fail(result.code ?? "SMTP_UNAVAILABLE", "SMTP connection or authentication failed", 503);
      return ok({ configured: true, healthy: true }, { headers: { "cache-control": "no-store" } });
    }
    if (body.action === "telegram_pair") {
      const result = await beginTelegramPairing("singleton", ip, prepareRecoveryTelegramWebhook);
      return ok(result, { headers: { "cache-control": "no-store" } });
    }

    return fail("BAD_REQUEST", "Unsupported recovery settings action", 422);
  } catch (error) {
    return serviceFailure(error);
  }
}
