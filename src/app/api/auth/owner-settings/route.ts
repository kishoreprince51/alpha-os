import { z } from "zod";
import { ownerGuard } from "@/lib/auth";
import { fail, handleError, ok, readJson } from "@/lib/api";
import { db } from "@/lib/db";
import { auditAuth } from "@/lib/auth-sessions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UpdateBody = z.object({
  ownerName: z.string().trim().min(1).max(100).optional(),
  email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()).optional(),
  username: z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9._-]{2,31}$/).optional(),
  recoveryMethod: z.enum(["EMAIL", "TELEGRAM"]).optional(),
  sessionIdleHours: z.number().int().min(1).max(168).optional(),
  sessionAbsoluteDays: z.number().int().min(1).max(30).optional(),
}).strict().refine((value) => Object.keys(value).length > 0, "Provide at least one setting to update");

function prismaCode(error: unknown): string | null {
  if (!error || typeof error !== "object" || !("code" in error)) return null;
  return typeof error.code === "string" ? error.code : null;
}

export async function GET() {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    const [owner, security] = await Promise.all([
      db.owner.findUnique({
        where: { id: "singleton" },
        select: { ownerName: true, email: true, username: true, preferredRecoveryChannel: true },
      }),
      db.ownerSecurityConfig.findUnique({ where: { id: "singleton" } }),
    ]);
    if (!owner) return fail("OWNER_NOT_FOUND", "Owner account is not available", 404);
    return ok({
      owner,
      security: {
        sessionIdleHours: security?.sessionIdleHours ?? 168,
        sessionAbsoluteDays: security?.sessionAbsoluteDays ?? 30,
      },
    }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return handleError(error);
  }
}

export async function PATCH(req: Request) {
  const denied = await ownerGuard();
  if (denied) return denied;
  const parsed = UpdateBody.safeParse(await readJson(req));
  if (!parsed.success) return fail("BAD_REQUEST", parsed.error.issues[0]?.message ?? "Invalid settings", 422);

  try {
    const current = await db.owner.findUnique({
      where: { id: "singleton" },
      select: { id: true, email: true },
    });
    if (!current) return fail("OWNER_NOT_FOUND", "Owner account is not available", 404);

    const { sessionIdleHours, sessionAbsoluteDays, ...profile } = parsed.data;
    const ownerUpdate = profile.email && profile.email !== current.email
      ? { ...profile, recoveryEmail: profile.email, recoveryEmailVerifiedAt: null }
      : profile;
    const existingSecurity = await db.ownerSecurityConfig.findUnique({ where: { id: "singleton" } });
    const idleHours = sessionIdleHours ?? existingSecurity?.sessionIdleHours ?? 168;
    const absoluteDays = sessionAbsoluteDays ?? existingSecurity?.sessionAbsoluteDays ?? 30;
    if (idleHours > absoluteDays * 24) {
      return fail("INVALID_SESSION_POLICY", "Session idle duration cannot exceed the absolute session duration", 422);
    }
    await db.$transaction(async (tx) => {
      if (Object.keys(profile).length) {
        await tx.owner.update({ where: { id: "singleton" }, data: ownerUpdate });
      }
      if (sessionIdleHours !== undefined || sessionAbsoluteDays !== undefined) {
        await tx.ownerSecurityConfig.upsert({
          where: { id: "singleton" },
          create: {
            id: "singleton",
            sessionIdleHours: sessionIdleHours ?? 168,
            sessionAbsoluteDays: sessionAbsoluteDays ?? 30,
          },
          update: {
            ...(sessionIdleHours === undefined ? {} : { sessionIdleHours }),
            ...(sessionAbsoluteDays === undefined ? {} : { sessionAbsoluteDays }),
          },
        });
      }
    });
    await auditAuth("OWNER_SETTINGS_UPDATED", "owner profile and security settings updated");
    return ok({ updated: true }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    if (prismaCode(error) === "P2002") {
      return fail("IDENTITY_IN_USE", "That email address or username is already assigned", 409);
    }
    return handleError(error);
  }
}
