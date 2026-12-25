import { createHmac, randomBytes, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { db } from "@/lib/db";
import { clientIpFromHeaders } from "@/lib/auth-config";
import { hashPassword, validatePasswordPolicy } from "@/lib/auth-core";
import {
  emailRecoveryConfigured,
  RecoveryDeliveryError,
  sendRecoveryCode,
  telegramOtpDeliveryConfigured,
  telegramRecoveryConfigured,
  type RecoveryChannel,
} from "./recovery-delivery";
import { getRecoveryRuntimeConfig } from "./recovery-config";

const OTP_TTL_MS = 5 * 60_000;
const PAIRING_TTL_MS = 10 * 60_000;
const RESET_GRANT_TTL_MS = 10 * 60_000;
const RESEND_COOLDOWN_MS = 60_000;
const REQUEST_WINDOW_MS = 15 * 60_000;
const MAX_OWNER_REQUESTS = 5;
const MAX_IP_REQUESTS = 10;
const MAX_VERIFY_REQUESTS_PER_IP = 25;
const MAX_ATTEMPTS = 5;
const OWNER_ID = "singleton";

export function trustedRecoveryIp(headers: Headers): string | null {
  return process.env.RATE_LIMIT_TRUST_PROXY === "1" ? clientIpFromHeaders(headers) : null;
}

export type RecoveryPurpose = "EMAIL_ENROLLMENT" | "PASSWORD_RESET" | "TELEGRAM_PAIRING";
export type CodeSender = (
  channel: RecoveryChannel,
  destination: string,
  code: string,
  purpose: Exclude<RecoveryPurpose, "TELEGRAM_PAIRING">,
) => Promise<void>;

export class RecoveryServiceError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "RecoveryServiceError";
  }
}

function recoveryPepper(): string {
  const secret = process.env.AUTH_SESSION_SECRET?.trim();
  if (!secret || secret.length < 32) {
    throw new RecoveryServiceError("RECOVERY_SECRET_UNAVAILABLE", "Recovery requires AUTH_SESSION_SECRET with at least 32 characters");
  }
  return secret;
}

function hmac(value: string): string {
  return createHmac("sha256", recoveryPepper()).update(value).digest("hex");
}

export function hashRecoverySecret(id: string, purpose: string, secret: string): string {
  return hmac(`recovery\0${id}\0${purpose}\0${secret}`);
}

function hashIp(ip: string | null | undefined): string {
  return hmac(`recovery-ip\0${ip?.trim() || "unknown"}`);
}

function constantTimeHexEqual(a: string, b: string): boolean {
  if (!/^[a-f0-9]{64}$/i.test(a) || !/^[a-f0-9]{64}$/i.test(b)) return false;
  const left = Buffer.from(a, "hex");
  const right = Buffer.from(b, "hex");
  return left.length === right.length && timingSafeEqual(left, right);
}

function newOtp(): string {
  return randomInt(0, 100_000_000).toString().padStart(8, "0");
}

function auditData(input: {
  ownerId: string | null;
  channel: RecoveryChannel;
  purpose: RecoveryPurpose;
  event: string;
  ipHash: string;
}) {
  return {
    ownerId: input.ownerId,
    channel: input.channel,
    purpose: input.purpose,
    event: input.event,
    ipHash: input.ipHash,
  };
}

type ChallengeInput = {
  id: string;
  ownerId: string | null;
  channel: RecoveryChannel;
  purpose: RecoveryPurpose;
  destination: string | null;
  secret: string;
  ip: string | null;
  ttlMs: number;
};

type ReserveResult =
  | { allowed: true; challengeId?: string; ipHash: string }
  | { allowed: false; reason: "COOLDOWN" | "OWNER_LIMIT" | "IP_LIMIT"; ipHash: string };

async function reserveRequest(input: ChallengeInput | Omit<ChallengeInput, "id" | "destination" | "secret" | "ttlMs">): Promise<ReserveResult> {
  const now = new Date();
  const ipHash = hashIp(input.ip);
  const ownerId = input.ownerId;
  const eventWindow = new Date(now.getTime() - REQUEST_WINDOW_MS);
  const cooldownWindow = new Date(now.getTime() - RESEND_COOLDOWN_MS);

  return db.$transaction(async (tx) => {
    await tx.recoveryChallenge.deleteMany({
      where: { expiresAt: { lt: new Date(now.getTime() - 24 * 60 * 60_000) } },
    });
    await tx.recoveryAudit.deleteMany({
      where: { createdAt: { lt: new Date(now.getTime() - 90 * 24 * 60 * 60_000) } },
    });

    const [ipRequests, ownerRequests, recentRequest] = await Promise.all([
      tx.recoveryAudit.count({
        where: {
          ipHash,
          channel: input.channel,
          event: { in: ["OTP_REQUESTED", "RATE_LIMITED"] },
          createdAt: { gte: eventWindow },
        },
      }),
      ownerId
        ? tx.recoveryAudit.count({
            where: {
              ownerId,
              channel: input.channel,
              event: { in: ["OTP_REQUESTED", "RATE_LIMITED"] },
              createdAt: { gte: eventWindow },
            },
          })
        : Promise.resolve(0),
      tx.recoveryAudit.findFirst({
        where: {
          channel: input.channel,
          event: { in: ["OTP_REQUESTED", "RATE_LIMITED"] },
          createdAt: { gte: cooldownWindow },
          ...(ownerId ? { ownerId } : { ipHash }),
        },
        select: { id: true },
      }),
    ]);

    const reason = ownerRequests >= MAX_OWNER_REQUESTS
      ? "OWNER_LIMIT"
      : ipRequests >= MAX_IP_REQUESTS
        ? "IP_LIMIT"
        : recentRequest
          ? "COOLDOWN"
          : null;

    if (reason) {
      await tx.recoveryAudit.create({
        data: auditData({ ownerId, channel: input.channel, purpose: input.purpose, event: "RATE_LIMITED", ipHash }),
      });
      return { allowed: false, reason, ipHash };
    }

    await tx.recoveryAudit.create({
      data: auditData({ ownerId, channel: input.channel, purpose: input.purpose, event: "OTP_REQUESTED", ipHash }),
    });

    if (!("secret" in input)) return { allowed: true, ipHash };

    await tx.recoveryChallenge.updateMany({
      where: { ownerId: input.ownerId!, channel: input.channel, consumedAt: null },
      data: { consumedAt: now, destination: null, grantHash: null, grantExpiresAt: null },
    });
    await tx.recoveryChallenge.create({
      data: {
        id: input.id,
        ownerId: input.ownerId!,
        channel: input.channel,
        purpose: input.purpose,
        destination: input.destination,
        secretHash: hashRecoverySecret(input.id, input.purpose, input.secret),
        requestIpHash: ipHash,
        expiresAt: new Date(now.getTime() + input.ttlMs),
      },
    });
    return { allowed: true, challengeId: input.id, ipHash };
  });
}

async function recordDelivery(input: {
  id: string;
  ownerId: string;
  channel: RecoveryChannel;
  purpose: RecoveryPurpose;
  ipHash: string;
  delivered: boolean;
}): Promise<void> {
  const now = new Date();
  await db.$transaction(async (tx) => {
    await tx.recoveryChallenge.updateMany({
      where: { id: input.id, consumedAt: null },
      data: {
        ...(input.delivered ? {} : { consumedAt: now }),
        ...(input.purpose === "PASSWORD_RESET" || !input.delivered ? { destination: null } : {}),
      },
    });
    await tx.recoveryAudit.create({
      data: auditData({
        ownerId: input.ownerId,
        channel: input.channel,
        purpose: input.purpose,
        event: input.delivered ? "DELIVERY_SENT" : "DELIVERY_FAILED",
        ipHash: input.ipHash,
      }),
    });
  });
}

function requestDecoy(): string {
  return randomUUID();
}

async function channelConfigured(channel: RecoveryChannel): Promise<boolean> {
  return channel === "EMAIL" ? emailRecoveryConfigured() : telegramOtpDeliveryConfigured();
}

function verifiedDestination(
  owner: {
    recoveryEmail: string | null;
    recoveryEmailVerifiedAt: Date | null;
    recoveryTelegramChatId: string | null;
    recoveryTelegramVerifiedAt: Date | null;
  } | null,
  channel: RecoveryChannel,
  configuredChatId: string | null,
): string | null {
  if (!owner) return null;
  if (channel === "EMAIL") return owner.recoveryEmailVerifiedAt && owner.recoveryEmail ? owner.recoveryEmail : null;
  const chatId = owner.recoveryTelegramVerifiedAt && owner.recoveryTelegramChatId
    ? owner.recoveryTelegramChatId
    : null;
  return chatId && (!configuredChatId || configuredChatId === chatId) ? chatId : null;
}

export async function requestPasswordRecoveryOtp(
  channel: RecoveryChannel,
  ip: string | null,
  identifier: string,
  sender: CodeSender = sendRecoveryCode,
): Promise<{ challengeId: string }> {
  const normalizedIdentifier = identifier.trim().toLowerCase();
  const owner = await db.owner.findFirst({
    where: {
      id: OWNER_ID,
      OR: [
        ...(normalizedIdentifier === "owner" ? [{ username: null, email: null }] : []),
        { username: normalizedIdentifier },
        { email: normalizedIdentifier },
      ],
    },
    select: {
      id: true,
      email: true,
      preferredRecoveryChannel: true,
      recoveryEmail: true,
      recoveryEmailVerifiedAt: true,
      recoveryTelegramChatId: true,
      recoveryTelegramVerifiedAt: true,
    },
  });
  if (!owner) {
    await reserveRequest({ ownerId: null, channel, purpose: "PASSWORD_RESET", ip });
    return { challengeId: requestDecoy() };
  }
  const recoveryConfig = await getRecoveryRuntimeConfig();
  const destination = verifiedDestination(owner, channel, recoveryConfig.telegramOwnerChatId);
  const id = randomUUID();
  const code = newOtp();

  if (!destination || !await channelConfigured(channel)) {
    await reserveRequest({ ownerId: owner?.id ?? null, channel, purpose: "PASSWORD_RESET", ip });
    return { challengeId: requestDecoy() };
  }

  const reserved = await reserveRequest({
    id,
    ownerId: owner.id,
    channel,
    purpose: "PASSWORD_RESET",
    destination,
    secret: code,
    ip,
    ttlMs: OTP_TTL_MS,
  });
  if (!reserved.allowed || !reserved.challengeId) return { challengeId: requestDecoy() };

  try {
    await sender(channel, destination, code, "PASSWORD_RESET");
  } catch {
    await recordDelivery({
      id,
      ownerId: owner.id,
      channel,
      purpose: "PASSWORD_RESET",
      ipHash: reserved.ipHash,
      delivered: false,
    });
    return { challengeId: requestDecoy() };
  }

  await recordDelivery({
    id,
    ownerId: owner.id,
    channel,
    purpose: "PASSWORD_RESET",
    ipHash: reserved.ipHash,
    delivered: true,
  });
  return { challengeId: id };
}

function normalizedEmail(value: unknown): string {
  if (typeof value !== "string") throw new RecoveryServiceError("BAD_EMAIL", "Enter a valid email address");
  const email = value.trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new RecoveryServiceError("BAD_EMAIL", "Enter a valid email address");
  }
  return email;
}

export async function requestEmailEnrollment(
  ownerId: string,
  inputEmail: unknown,
  ip: string | null,
  sender: CodeSender = sendRecoveryCode,
): Promise<{ challengeId: string; expiresInSeconds: number }> {
  const owner = await db.owner.findUnique({ where: { id: ownerId }, select: { id: true, email: true } });
  if (!owner) throw new RecoveryServiceError("OWNER_NOT_FOUND", "Owner account is not available");
  const email = normalizedEmail(
    typeof inputEmail === "string" && inputEmail.trim()
      ? inputEmail
      : owner.email ?? process.env.OWNER_RECOVERY_EMAIL,
  );
  if (!await emailRecoveryConfigured()) {
    throw new RecoveryServiceError("SMTP_NOT_CONFIGURED", "Configure SMTP before verifying a recovery email");
  }

  const id = randomUUID();
  const code = newOtp();
  const reserved = await reserveRequest({
    id,
    ownerId,
    channel: "EMAIL",
    purpose: "EMAIL_ENROLLMENT",
    destination: email,
    secret: code,
    ip,
    ttlMs: OTP_TTL_MS,
  });
  if (!reserved.allowed) {
    throw new RecoveryServiceError(`RECOVERY_${reserved.reason}`, "Wait before requesting another code");
  }
  if (!reserved.challengeId) throw new RecoveryServiceError("RECOVERY_UNAVAILABLE", "Could not create a verification challenge");

  try {
    await sender("EMAIL", email, code, "EMAIL_ENROLLMENT");
  } catch {
    await recordDelivery({
      id,
      ownerId,
      channel: "EMAIL",
      purpose: "EMAIL_ENROLLMENT",
      ipHash: reserved.ipHash,
      delivered: false,
    });
    throw new RecoveryServiceError("EMAIL_DELIVERY_FAILED", "Email delivery failed; check SMTP configuration and try again later");
  }

  await recordDelivery({
    id,
    ownerId,
    channel: "EMAIL",
    purpose: "EMAIL_ENROLLMENT",
    ipHash: reserved.ipHash,
    delivered: true,
  });
  return { challengeId: id, expiresInSeconds: OTP_TTL_MS / 1000 };
}

export async function beginTelegramPairing(
  ownerId: string,
  ip: string | null,
  prepareWebhook: () => Promise<string>,
): Promise<{ botLink: string; expiresInSeconds: number }> {
  if (!await telegramRecoveryConfigured()) {
    throw new RecoveryServiceError("TELEGRAM_NOT_CONFIGURED", "Configure a dedicated recovery bot and public HTTPS webhook URL");
  }
  const configuredChatId = (await getRecoveryRuntimeConfig()).telegramOwnerChatId;
  if (configuredChatId && !/^-?\d{5,20}$/.test(configuredChatId)) {
    throw new RecoveryServiceError("TELEGRAM_CHAT_ID_INVALID", "TELEGRAM_OWNER_CHAT_ID must be numeric when set");
  }
  const id = randomBytes(12).toString("base64url");
  const token = `${id}${randomBytes(32).toString("base64url")}`;
  const reserved = await reserveRequest({
    id,
    ownerId,
    channel: "TELEGRAM",
    purpose: "TELEGRAM_PAIRING",
    destination: null,
    secret: token,
    ip,
    ttlMs: PAIRING_TTL_MS,
  });
  if (!reserved.allowed) {
    throw new RecoveryServiceError(`RECOVERY_${reserved.reason}`, "Wait before starting another Telegram pairing");
  }
  if (!reserved.challengeId) throw new RecoveryServiceError("RECOVERY_UNAVAILABLE", "Could not create a pairing challenge");

  try {
    const username = await prepareWebhook();
    return {
      botLink: `https://t.me/${username}?start=${token}`,
      expiresInSeconds: PAIRING_TTL_MS / 1000,
    };
  } catch (error) {
    await recordDelivery({
      id,
      ownerId,
      channel: "TELEGRAM",
      purpose: "TELEGRAM_PAIRING",
      ipHash: reserved.ipHash,
      delivered: false,
    });
    if (error instanceof RecoveryDeliveryError) {
      throw new RecoveryServiceError(error.code, error.message);
    }
    throw new RecoveryServiceError("TELEGRAM_WEBHOOK_FAILED", "Telegram webhook setup failed");
  }
}

type OtpResult =
  | { ok: true; resetToken?: string }
  | { ok: false; reason: "INVALID" | "EXPIRED" | "ATTEMPTS" | "RATE_LIMITED" };

async function verifyOtp(input: {
  challengeId: string;
  code: string;
  ownerId?: string;
  purpose: "EMAIL_ENROLLMENT" | "PASSWORD_RESET";
  ip: string | null;
}): Promise<OtpResult> {
  const now = new Date();
  const ipHash = hashIp(input.ip);
  const resetToken = input.purpose === "PASSWORD_RESET" ? randomBytes(32).toString("base64url") : undefined;

  return db.$transaction(async (tx) => {
    const challenge = await tx.recoveryChallenge.findUnique({ where: { id: input.challengeId } });
    if (
      !challenge
      || challenge.purpose !== input.purpose
      || (input.ownerId && challenge.ownerId !== input.ownerId)
      || challenge.verifiedAt
    ) {
      return { ok: false, reason: "INVALID" };
    }
    if (challenge.attempts >= MAX_ATTEMPTS) return { ok: false, reason: "ATTEMPTS" };
    if (challenge.consumedAt) return { ok: false, reason: "INVALID" };
    if (challenge.expiresAt.getTime() <= now.getTime()) return { ok: false, reason: "EXPIRED" };

    const windowStart = new Date(now.getTime() - REQUEST_WINDOW_MS);
    const recentVerifications = await tx.recoveryAudit.count({
      where: {
        ownerId: challenge.ownerId,
        channel: challenge.channel,
        ipHash,
        event: { in: ["OTP_VERIFY_ATTEMPT", "RATE_LIMITED"] },
        createdAt: { gte: windowStart },
      },
    });
    if (recentVerifications >= MAX_VERIFY_REQUESTS_PER_IP) {
      await tx.recoveryAudit.create({
        data: auditData({
          ownerId: challenge.ownerId,
          channel: challenge.channel as RecoveryChannel,
          purpose: input.purpose,
          event: "RATE_LIMITED",
          ipHash,
        }),
      });
      return { ok: false, reason: "RATE_LIMITED" };
    }
    await tx.recoveryAudit.create({
      data: auditData({
        ownerId: challenge.ownerId,
        channel: challenge.channel as RecoveryChannel,
        purpose: input.purpose,
        event: "OTP_VERIFY_ATTEMPT",
        ipHash,
      }),
    });

    const candidate = hashRecoverySecret(challenge.id, challenge.purpose, input.code);
    const matches = constantTimeHexEqual(candidate, challenge.secretHash);
    if (!matches) {
      const nextAttempts = challenge.attempts + 1;
      const updated = await tx.recoveryChallenge.updateMany({
        where: {
          id: challenge.id,
          attempts: challenge.attempts,
          consumedAt: null,
          verifiedAt: null,
          expiresAt: { gt: now },
        },
        data: {
          attempts: { increment: 1 },
          ...(nextAttempts >= MAX_ATTEMPTS ? { consumedAt: now, destination: null } : {}),
        },
      });
      if (updated.count === 1) {
        await tx.recoveryAudit.create({
          data: auditData({
            ownerId: challenge.ownerId,
            channel: challenge.channel as RecoveryChannel,
            purpose: input.purpose,
            event: "OTP_INVALID",
            ipHash,
          }),
        });
      }
      return { ok: false, reason: nextAttempts >= MAX_ATTEMPTS ? "ATTEMPTS" : "INVALID" };
    }

    if (input.purpose === "EMAIL_ENROLLMENT") {
      if (challenge.channel !== "EMAIL" || !challenge.destination) return { ok: false, reason: "INVALID" };
      const consumed = await tx.recoveryChallenge.updateMany({
        where: {
          id: challenge.id,
          attempts: challenge.attempts,
          consumedAt: null,
          verifiedAt: null,
          expiresAt: { gt: now },
        },
        data: { consumedAt: now, destination: null },
      });
      if (consumed.count !== 1) return { ok: false, reason: "INVALID" };
      await tx.owner.update({
        where: { id: challenge.ownerId },
        data: { recoveryEmail: challenge.destination, recoveryEmailVerifiedAt: now },
      });
      await tx.recoveryAudit.create({
        data: auditData({
          ownerId: challenge.ownerId,
          channel: "EMAIL",
          purpose: input.purpose,
          event: "CONTACT_VERIFIED",
          ipHash,
        }),
      });
      return { ok: true };
    }

    const grantHash = hashRecoverySecret(challenge.id, "PASSWORD_RESET_GRANT", resetToken!);
    const verified = await tx.recoveryChallenge.updateMany({
      where: {
        id: challenge.id,
        attempts: challenge.attempts,
        consumedAt: null,
        verifiedAt: null,
        expiresAt: { gt: now },
      },
      data: {
        verifiedAt: now,
        grantHash,
        grantExpiresAt: new Date(now.getTime() + RESET_GRANT_TTL_MS),
      },
    });
    if (verified.count !== 1) return { ok: false, reason: "INVALID" };
    await tx.recoveryAudit.create({
      data: auditData({
        ownerId: challenge.ownerId,
        channel: challenge.channel as RecoveryChannel,
        purpose: input.purpose,
        event: "OTP_VERIFIED",
        ipHash,
      }),
    });
    return { ok: true, resetToken };
  });
}

function verificationError(reason: Extract<OtpResult, { ok: false }>["reason"]): RecoveryServiceError {
  if (reason === "EXPIRED") return new RecoveryServiceError("OTP_EXPIRED", "The code expired; request a new one");
  if (reason === "ATTEMPTS") return new RecoveryServiceError("OTP_ATTEMPTS_EXCEEDED", "Too many invalid attempts; request a new code");
  if (reason === "RATE_LIMITED") return new RecoveryServiceError("OTP_RATE_LIMITED", "Too many verification attempts; wait before trying again");
  return new RecoveryServiceError("OTP_INVALID", "The code is invalid, expired, or already used");
}

export async function verifyEmailEnrollment(
  ownerId: string,
  challengeId: string,
  code: string,
  ip: string | null,
): Promise<void> {
  const result = await verifyOtp({ ownerId, challengeId, code, purpose: "EMAIL_ENROLLMENT", ip });
  if (!result.ok) throw verificationError(result.reason);
}

export async function verifyPasswordRecoveryOtp(
  challengeId: string,
  code: string,
  ip: string | null,
): Promise<{ resetToken: string }> {
  const result = await verifyOtp({ challengeId, code, purpose: "PASSWORD_RESET", ip });
  if (!result.ok) throw verificationError(result.reason);
  if (!result.resetToken) throw new RecoveryServiceError("OTP_INVALID", "The code is invalid, expired, or already used");
  return { resetToken: result.resetToken };
}

export async function completePasswordRecovery(input: {
  challengeId: string;
  resetToken: string;
  newPassword: string;
  confirmPassword: string;
  ip: string | null;
}): Promise<{ revokedSessions: number }> {
  const policy = validatePasswordPolicy(input.newPassword);
  if (!policy.ok) throw new RecoveryServiceError("WEAK_PASSWORD", policy.reason);
  if (input.newPassword !== input.confirmPassword) {
    throw new RecoveryServiceError("PASSWORD_MISMATCH", "Passwords do not match");
  }

  const passwordHash = hashPassword(input.newPassword);
  const ipHash = hashIp(input.ip);
  const now = new Date();
  const grantHash = hashRecoverySecret(input.challengeId, "PASSWORD_RESET_GRANT", input.resetToken);

  return db.$transaction(async (tx) => {
    const challenge = await tx.recoveryChallenge.findUnique({ where: { id: input.challengeId } });
    if (
      !challenge
      || challenge.purpose !== "PASSWORD_RESET"
      || !challenge.verifiedAt
      || challenge.consumedAt
      || !challenge.grantExpiresAt
      || challenge.grantExpiresAt.getTime() <= now.getTime()
      || !challenge.grantHash
      || !constantTimeHexEqual(grantHash, challenge.grantHash)
    ) {
      throw new RecoveryServiceError("RESET_GRANT_INVALID", "The recovery session expired; request a new code");
    }

    const consumed = await tx.recoveryChallenge.updateMany({
      where: {
        id: challenge.id,
        purpose: "PASSWORD_RESET",
        consumedAt: null,
        grantHash: challenge.grantHash,
        grantExpiresAt: { gt: now },
      },
      data: { consumedAt: now, grantHash: null, grantExpiresAt: null, destination: null },
    });
    if (consumed.count !== 1) {
      throw new RecoveryServiceError("RESET_GRANT_INVALID", "The recovery session expired; request a new code");
    }

    const sessions = await tx.authSession.updateMany({
      where: { ownerKey: OWNER_ID, revokedAt: null },
      data: { revokedAt: now, revokeReason: "PASSWORD_RECOVERY" },
    });
    await tx.owner.update({
      where: { id: OWNER_ID },
      data: { passwordHash, updatedAt: now },
    });
    await tx.recoveryAudit.create({
      data: auditData({
        ownerId: OWNER_ID,
        channel: challenge.channel as RecoveryChannel,
        purpose: "PASSWORD_RESET",
        event: "PASSWORD_RESET",
        ipHash,
      }),
    });
    return { revokedSessions: sessions.count };
  });
}

export async function bindTelegramPairing(input: {
  payload: string;
  chatId: string;
  chatType: string;
  ip: string | null;
}): Promise<boolean> {
  if (!/^[A-Za-z0-9_-]{59}$/.test(input.payload) || !/^-?\d{5,20}$/.test(input.chatId) || input.chatType !== "private") {
    return false;
  }
  const id = input.payload.slice(0, 16);
  const configuredChatId = process.env.TELEGRAM_OWNER_CHAT_ID?.trim();
  const ipHash = hashIp(input.ip);
  const now = new Date();

  return db.$transaction(async (tx) => {
    const challenge = await tx.recoveryChallenge.findUnique({ where: { id } });
    if (
      !challenge
      || challenge.channel !== "TELEGRAM"
      || challenge.purpose !== "TELEGRAM_PAIRING"
      || challenge.consumedAt
      || challenge.verifiedAt
      || challenge.expiresAt.getTime() <= now.getTime()
      || challenge.attempts >= MAX_ATTEMPTS
    ) {
      return false;
    }

    const candidate = hashRecoverySecret(challenge.id, challenge.purpose, input.payload);
    const idAllowed = !configuredChatId || configuredChatId === input.chatId;
    if (!idAllowed || !constantTimeHexEqual(candidate, challenge.secretHash)) {
      const nextAttempts = challenge.attempts + 1;
      await tx.recoveryChallenge.updateMany({
        where: { id, attempts: challenge.attempts, consumedAt: null, verifiedAt: null, expiresAt: { gt: now } },
        data: { attempts: { increment: 1 }, ...(nextAttempts >= MAX_ATTEMPTS ? { consumedAt: now } : {}) },
      });
      await tx.recoveryAudit.create({
        data: auditData({
          ownerId: challenge.ownerId,
          channel: "TELEGRAM",
          purpose: "TELEGRAM_PAIRING",
          event: "PAIRING_REJECTED",
          ipHash,
        }),
      });
      return false;
    }

    const claimed = await tx.recoveryChallenge.updateMany({
      where: {
        id,
        attempts: challenge.attempts,
        consumedAt: null,
        verifiedAt: null,
        expiresAt: { gt: now },
      },
      data: { consumedAt: now, verifiedAt: now },
    });
    if (claimed.count !== 1) return false;

    await tx.owner.update({
      where: { id: challenge.ownerId },
      data: { recoveryTelegramChatId: input.chatId, recoveryTelegramVerifiedAt: now },
    });
    await tx.recoveryAudit.create({
      data: auditData({
        ownerId: challenge.ownerId,
        channel: "TELEGRAM",
        purpose: "TELEGRAM_PAIRING",
        event: "CONTACT_VERIFIED",
        ipHash,
      }),
    });
    return true;
  });
}

export async function getOwnerRecoveryStatus(ownerId: string) {
  const owner = await db.owner.findUnique({
    where: { id: ownerId },
    select: {
      email: true,
      preferredRecoveryChannel: true,
      recoveryEmail: true,
      recoveryEmailVerifiedAt: true,
      recoveryTelegramChatId: true,
      recoveryTelegramVerifiedAt: true,
    },
  });
  if (!owner) throw new RecoveryServiceError("OWNER_NOT_FOUND", "Owner account is not available");
  const recoveryConfig = await getRecoveryRuntimeConfig();
  const address = owner.recoveryEmail;
  return {
    email: {
      verified: !!owner.recoveryEmailVerifiedAt && !!address,
      masked: address ? maskEmail(address) : null,
      candidateConfigured: !!(address || owner.email),
    },
    telegram: {
      verified: !!owner.recoveryTelegramVerifiedAt && !!owner.recoveryTelegramChatId,
      chatIdMasked: owner.recoveryTelegramChatId ? `…${owner.recoveryTelegramChatId.slice(-4)}` : null,
      configured: await telegramRecoveryConfigured(),
    },
    emailSmtpConfigured: await emailRecoveryConfigured(),
    preferredChannel: owner.preferredRecoveryChannel,
    configuredTelegramChatId: recoveryConfig.telegramOwnerChatId ? `…${recoveryConfig.telegramOwnerChatId.slice(-4)}` : null,
  };
}

function maskEmail(value: string): string {
  const at = value.lastIndexOf("@");
  if (at <= 0) return "configured";
  const local = value.slice(0, at);
  const domain = value.slice(at + 1);
  return `${local[0]}${"*".repeat(Math.min(6, Math.max(2, local.length - 1)))}@${domain}`;
}
