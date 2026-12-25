import { z } from "zod";
import { ownerGuard } from "@/lib/auth";
import { fail, handleError, ok, readJson } from "@/lib/api";
import { RecoveryConfigError, getRecoveryConfigStatus, saveRecoveryRuntimeConfig } from "@/lib/auth/recovery-config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ConfigBody = z.object({
  emailSmtpHost: z.string().trim().min(1).max(255).optional(),
  emailSmtpPort: z.number().int().min(1).max(65535).optional(),
  emailSmtpUser: z.string().trim().min(1).max(320).optional(),
  emailSmtpPassword: z.string().min(1).max(1024).optional(),
  emailFrom: z.string().trim().email().max(254).optional(),
  telegramBotToken: z.string().trim().min(1).max(256).optional(),
  telegramWebhookSecret: z.string().trim().min(32).max(256).optional(),
  ownerRecoveryPublicUrl: z.string().trim().url().max(2048).optional(),
  telegramOwnerChatId: z.string().trim().regex(/^-?\d{5,20}$/).optional(),
  clearSmtp: z.boolean().optional(),
  clearTelegram: z.boolean().optional(),
}).strict();

export async function GET() {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    return ok(await getRecoveryConfigStatus(), { headers: { "cache-control": "no-store" } });
  } catch (error) {
    if (error instanceof RecoveryConfigError) {
      return fail(error.code, error.message, 503);
    }
    return handleError(error);
  }
}

export async function PATCH(req: Request) {
  const denied = await ownerGuard();
  if (denied) return denied;
  const parsed = ConfigBody.safeParse(await readJson(req));
  if (!parsed.success) return fail("BAD_REQUEST", parsed.error.issues[0]?.message ?? "Invalid recovery configuration", 422);
  try {
    await saveRecoveryRuntimeConfig(parsed.data);
    return ok(await getRecoveryConfigStatus(), { headers: { "cache-control": "no-store" } });
  } catch (error) {
    if (error instanceof RecoveryConfigError) {
      return fail(error.code, error.message, error.code.endsWith("UNAVAILABLE") || error.code.endsWith("FAILED") ? 503 : 422);
    }
    return handleError(error);
  }
}
