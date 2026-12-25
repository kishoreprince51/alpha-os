import { z } from "zod";
import { ok, fail, parseStrictJson } from "@/lib/api";
import { db } from "@/lib/db";
import { sessionSecret, trustedClientIpFromHeaders } from "@/lib/auth-config";
import { hashPassword, timingSafeEqualString, validatePasswordPolicy, setupLimiter } from "@/lib/auth-core";
import { auditAuth } from "@/lib/auth-sessions";
import { getOwnerInitializationState } from "@/lib/auth/owner-state";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SetupBody = z.object({
  setupToken: z.string().min(1).max(512),
  ownerName: z.string().trim().min(1).max(100),
  email: z.union([z.literal(""), z.string().trim().email().max(254)])
    .transform((value) => value ? value.toLowerCase() : null)
    .optional(),
  username: z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9._-]{2,31}$/),
  password: z.string().min(1).max(128),
  confirmPassword: z.string().min(1).max(128),
  recoveryMethod: z.enum(["EMAIL", "TELEGRAM"]),
}).strict();

function prismaCode(error: unknown): string | null {
  if (!error || typeof error !== "object" || !("code" in error)) return null;
  return typeof error.code === "string" ? error.code : null;
}

class SetupAlreadyInitializedError extends Error {}

export async function POST(req: Request) {
  const ip = trustedClientIpFromHeaders(req.headers);
  const key = `setup:${ip ?? "local"}`;
  const limit = setupLimiter.check(key);
  if (!limit.allowed) {
    await auditAuth("RATE_LIMITED", "owner setup attempts exhausted", ip);
    return fail("RATE_LIMITED", `Too many attempts — retry in ${limit.retryAfterSec}s`, 429);
  }

  let state: Awaited<ReturnType<typeof getOwnerInitializationState>>;
  try {
    state = await getOwnerInitializationState();
  } catch {
    return fail("DATABASE_UNAVAILABLE", "Database schema is unavailable; run the safe database migration first", 503);
  }
  if (state.setupLocked) {
    setupLimiter.recordFailure(key);
    await auditAuth("SETUP_DENIED", "owner initialization is locked", ip);
    return fail("SETUP_LOCKED", "Owner initialization is already complete — sign in instead", 409);
  }

  const configuredToken = process.env.OWNER_SETUP_TOKEN?.trim();
  if (!configuredToken || configuredToken.length < 32) {
    return fail("SETUP_TOKEN_NOT_CONFIGURED", "The operator must configure OWNER_SETUP_TOKEN with at least 32 characters before setup", 503);
  }
  if (!sessionSecret() || (process.env.AUTH_SESSION_SECRET?.trim().length ?? 0) < 32) {
    return fail("AUTH_NOT_CONFIGURED", "Configure AUTH_SESSION_SECRET with at least 32 characters before initializing the owner account", 503);
  }

  const parsed = await parseStrictJson(req, SetupBody);
  if (!parsed.ok) {
    setupLimiter.recordFailure(key);
    return parsed.response;
  }
  if (!timingSafeEqualString(parsed.data.setupToken, configuredToken)) {
    setupLimiter.recordFailure(key);
    await auditAuth("SETUP_DENIED", "invalid owner setup token", ip);
    return fail("SETUP_TOKEN_INVALID", "The setup authorization token is invalid", 403);
  }

  const { ownerName, email = null, username, password, confirmPassword, recoveryMethod } = parsed.data;
  const policy = validatePasswordPolicy(password);
  if (!policy.ok) {
    setupLimiter.recordFailure(key);
    return fail("WEAK_PASSWORD", policy.reason, 422);
  }
  if (confirmPassword !== password) {
    setupLimiter.recordFailure(key);
    return fail("PASSWORD_MISMATCH", "Passwords do not match", 422);
  }

  const passwordHash = hashPassword(password);
  try {
    await db.$transaction(async (tx) => {
      const claimed = await tx.$executeRaw`INSERT INTO "OwnerSetupLock" ("id") VALUES (${"singleton"}) ON CONFLICT ("id") DO NOTHING`;
      if (claimed !== 1) throw new SetupAlreadyInitializedError();
      await tx.owner.create({
        data: {
          id: "singleton",
          ownerName,
          email,
          username,
          preferredRecoveryChannel: recoveryMethod,
          recoveryEmail: recoveryMethod === "EMAIL" ? email : null,
          passwordHash,
        },
      });
    });
  } catch (error) {
    let locked = false;
    try {
      locked = (await getOwnerInitializationState()).setupLocked;
    } catch {
      // The original database error is reported below.
    }
    if (locked || error instanceof SetupAlreadyInitializedError || prismaCode(error) === "P2002") {
      setupLimiter.recordFailure(key);
      await auditAuth("SETUP_DENIED", "concurrent owner initialization lost the singleton claim", ip);
      return fail("SETUP_LOCKED", "Owner initialization is already complete — sign in instead", 409);
    }
    console.error("[auth] owner initialization failed", { code: prismaCode(error) ?? "UNKNOWN" });
    return fail("DATABASE_UNAVAILABLE", "Owner initialization could not be saved; check the database and retry", 503);
  }

  setupLimiter.reset(key);
  await auditAuth("OWNER_BOOTSTRAPPED", "owner account initialized; sign-in required", ip);
  return ok({ initialized: true, requiresSignIn: true }, { status: 201, headers: { "cache-control": "no-store" } });
}
