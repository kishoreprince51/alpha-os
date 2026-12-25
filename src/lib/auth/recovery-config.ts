import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { isIP } from "node:net";
import { db } from "@/lib/db";

export class RecoveryConfigError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
    this.name = "RecoveryConfigError";
  }
}

export type RecoveryRuntimeConfig = {
  emailSmtpHost: string | null;
  emailSmtpPort: number | null;
  emailSmtpUser: string | null;
  emailSmtpPassword: string | null;
  emailFrom: string | null;
  telegramBotToken: string | null;
  telegramWebhookSecret: string | null;
  ownerRecoveryPublicUrl: string | null;
  telegramOwnerChatId: string | null;
};

export type RecoveryConfigInput = {
  emailSmtpHost?: string;
  emailSmtpPort?: number;
  emailSmtpUser?: string;
  emailSmtpPassword?: string;
  emailFrom?: string;
  telegramBotToken?: string;
  telegramWebhookSecret?: string;
  ownerRecoveryPublicUrl?: string;
  telegramOwnerChatId?: string;
  clearSmtp?: boolean;
  clearTelegram?: boolean;
};

function encryptionKey(): Buffer {
  const secret = process.env.AUTH_SESSION_SECRET?.trim();
  if (!secret || secret.length < 32) {
    throw new RecoveryConfigError("AUTH_CONFIG_KEY_UNAVAILABLE", "Configure AUTH_SESSION_SECRET with at least 32 characters to store recovery credentials");
  }
  return createHash("sha256").update("alpha-os-owner-recovery-config\0").update(secret).digest();
}

function encryptSecret(value: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return `v1.${iv.toString("base64url")}.${cipher.getAuthTag().toString("base64url")}.${ciphertext.toString("base64url")}`;
}

function decryptSecret(value: string | null): string | null {
  if (!value) return null;
  try {
    const [version, ivValue, tagValue, ciphertextValue] = value.split(".");
    if (version !== "v1" || !ivValue || !tagValue || !ciphertextValue) throw new Error("invalid format");
    const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(ivValue, "base64url"));
    decipher.setAuthTag(Buffer.from(tagValue, "base64url"));
    return Buffer.concat([
      decipher.update(Buffer.from(ciphertextValue, "base64url")),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    throw new RecoveryConfigError("RECOVERY_CONFIG_DECRYPT_FAILED", "Saved recovery credentials cannot be decrypted; verify AUTH_SESSION_SECRET and re-enter the credentials");
  }
}

function envValue(name: string): string | null {
  const value = process.env[name]?.trim();
  return value || null;
}

export async function getRecoveryRuntimeConfig(): Promise<RecoveryRuntimeConfig> {
  const stored = await db.ownerRecoveryConfig.findUnique({ where: { id: "singleton" } });
  if (!stored) {
    const port = Number(process.env.EMAIL_SMTP_PORT);
    return {
      emailSmtpHost: envValue("EMAIL_SMTP_HOST"),
      emailSmtpPort: Number.isInteger(port) && port >= 1 && port <= 65535 ? port : null,
      emailSmtpUser: envValue("EMAIL_SMTP_USER"),
      emailSmtpPassword: process.env.EMAIL_SMTP_PASSWORD || null,
      emailFrom: envValue("EMAIL_FROM"),
      telegramBotToken: envValue("TELEGRAM_BOT_TOKEN"),
      telegramWebhookSecret: envValue("TELEGRAM_WEBHOOK_SECRET"),
      ownerRecoveryPublicUrl: envValue("OWNER_RECOVERY_PUBLIC_URL"),
      telegramOwnerChatId: envValue("TELEGRAM_OWNER_CHAT_ID"),
    };
  }
  return {
    emailSmtpHost: stored.emailSmtpHost,
    emailSmtpPort: stored.emailSmtpPort,
    emailSmtpUser: stored.emailSmtpUser,
    emailSmtpPassword: decryptSecret(stored.emailSmtpPasswordCiphertext),
    emailFrom: stored.emailFrom,
    telegramBotToken: decryptSecret(stored.telegramBotTokenCiphertext),
    telegramWebhookSecret: decryptSecret(stored.telegramWebhookSecretCiphertext),
    ownerRecoveryPublicUrl: stored.ownerRecoveryPublicUrl,
    telegramOwnerChatId: stored.telegramOwnerChatId,
  };
}

export function validateRecoveryPublicUrl(value: string | null): string | null {
  if (!value) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new RecoveryConfigError("TELEGRAM_WEBHOOK_URL_INVALID", "Recovery public URL must be a valid public HTTPS URL");
  }
  const host = url.hostname.toLowerCase();
  let address = host.replace(/^\[|\]$/g, "");
  const mappedIpv4 = address.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (mappedIpv4) address = mappedIpv4[1];
  const ipv4 = address.split(".").map(Number);
  const privateIpv4 = isIP(address) === 4 && (
    ipv4[0] === 0
    || ipv4[0] === 10
    || ipv4[0] === 127
    || ipv4[0] >= 224
    || (ipv4[0] === 100 && ipv4[1] >= 64 && ipv4[1] <= 127)
    || (ipv4[0] === 169 && ipv4[1] === 254)
    || (ipv4[0] === 172 && ipv4[1] >= 16 && ipv4[1] <= 31)
    || (ipv4[0] === 192 && (ipv4[1] === 168 || ipv4[1] === 0))
    || (ipv4[0] === 198 && (ipv4[1] === 18 || ipv4[1] === 19 || ipv4[1] === 51))
    || (ipv4[0] === 203 && ipv4[1] === 0 && ipv4[2] === 113)
  );
  const privateIpv6 = address === "::" || address === "::1"
    || /^(fc|fd|fe[89ab]|ff)/i.test(address)
    || /^2001:db8:/i.test(address);
  if (
    url.protocol !== "https:"
    || url.username
    || url.password
    || !host
    || host === "localhost"
    || host.endsWith(".localhost")
    || host.endsWith(".local")
    || (isIP(address) !== 0 && (privateIpv4 || privateIpv6))
  ) {
    throw new RecoveryConfigError("TELEGRAM_WEBHOOK_URL_INVALID", "Recovery public URL must use public HTTPS");
  }
  url.pathname = url.pathname.replace(/\/+$/, "");
  url.search = "";
  url.hash = "";
  return url.toString().replace(/\/$/, "");
}

function hasEmailConfig(config: RecoveryRuntimeConfig): boolean {
  return !!(config.emailSmtpHost || config.emailSmtpPort || config.emailSmtpUser || config.emailSmtpPassword || config.emailFrom);
}

function emailConfigComplete(config: RecoveryRuntimeConfig): boolean {
  return !!(
    config.emailSmtpHost
    && config.emailSmtpPort
    && config.emailSmtpUser
    && config.emailSmtpPassword
    && config.emailFrom
  );
}

function hasTelegramConfig(config: RecoveryRuntimeConfig): boolean {
  return !!(
    config.telegramBotToken
    || config.telegramWebhookSecret
    || config.ownerRecoveryPublicUrl
    || config.telegramOwnerChatId
  );
}

function telegramConfigComplete(config: RecoveryRuntimeConfig): boolean {
  return !!(
    config.telegramBotToken
    && /^\d{6,}:[A-Za-z0-9_-]{20,}$/.test(config.telegramBotToken)
    && config.telegramWebhookSecret
    && /^[A-Za-z0-9_-]{32,256}$/.test(config.telegramWebhookSecret)
    && config.ownerRecoveryPublicUrl
  );
}

export async function saveRecoveryRuntimeConfig(input: RecoveryConfigInput): Promise<void> {
  const current = await getRecoveryRuntimeConfig();
  const next: RecoveryRuntimeConfig = {
    emailSmtpHost: input.clearSmtp ? null : input.emailSmtpHost?.trim() || current.emailSmtpHost,
    emailSmtpPort: input.clearSmtp ? null : input.emailSmtpPort ?? current.emailSmtpPort,
    emailSmtpUser: input.clearSmtp ? null : input.emailSmtpUser?.trim() || current.emailSmtpUser,
    emailSmtpPassword: input.clearSmtp ? null : input.emailSmtpPassword || current.emailSmtpPassword,
    emailFrom: input.clearSmtp ? null : input.emailFrom?.trim().toLowerCase() || current.emailFrom,
    telegramBotToken: input.clearTelegram ? null : input.telegramBotToken?.trim() || current.telegramBotToken,
    telegramWebhookSecret: input.clearTelegram ? null : input.telegramWebhookSecret?.trim() || current.telegramWebhookSecret,
    ownerRecoveryPublicUrl: input.clearTelegram
      ? null
      : input.ownerRecoveryPublicUrl?.trim() || current.ownerRecoveryPublicUrl,
    telegramOwnerChatId: input.clearTelegram ? null : input.telegramOwnerChatId?.trim() || current.telegramOwnerChatId,
  };

  if (hasEmailConfig(next) && !emailConfigComplete(next)) {
    throw new RecoveryConfigError("SMTP_CONFIG_INCOMPLETE", "Configure SMTP host, port, username, password, and sender address together");
  }
  if (next.emailFrom && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(next.emailFrom)) {
    throw new RecoveryConfigError("BAD_EMAIL", "Enter a valid SMTP sender email address");
  }
  if (hasTelegramConfig(next) && !telegramConfigComplete(next)) {
    throw new RecoveryConfigError("TELEGRAM_CONFIG_INCOMPLETE", "Configure a valid bot token, 32-character webhook secret, and public HTTPS URL together");
  }
  if (next.telegramOwnerChatId && !/^-?\d{5,20}$/.test(next.telegramOwnerChatId)) {
    throw new RecoveryConfigError("TELEGRAM_CHAT_ID_INVALID", "Telegram owner chat ID must be numeric");
  }
  next.ownerRecoveryPublicUrl = validateRecoveryPublicUrl(next.ownerRecoveryPublicUrl);

  await db.ownerRecoveryConfig.upsert({
    where: { id: "singleton" },
    create: {
      id: "singleton",
      emailSmtpHost: next.emailSmtpHost,
      emailSmtpPort: next.emailSmtpPort,
      emailSmtpUser: next.emailSmtpUser,
      emailSmtpPasswordCiphertext: next.emailSmtpPassword ? encryptSecret(next.emailSmtpPassword) : null,
      emailFrom: next.emailFrom,
      telegramBotTokenCiphertext: next.telegramBotToken ? encryptSecret(next.telegramBotToken) : null,
      telegramWebhookSecretCiphertext: next.telegramWebhookSecret ? encryptSecret(next.telegramWebhookSecret) : null,
      ownerRecoveryPublicUrl: next.ownerRecoveryPublicUrl,
      telegramOwnerChatId: next.telegramOwnerChatId,
    },
    update: {
      emailSmtpHost: next.emailSmtpHost,
      emailSmtpPort: next.emailSmtpPort,
      emailSmtpUser: next.emailSmtpUser,
      emailSmtpPasswordCiphertext: next.emailSmtpPassword ? encryptSecret(next.emailSmtpPassword) : null,
      emailFrom: next.emailFrom,
      telegramBotTokenCiphertext: next.telegramBotToken ? encryptSecret(next.telegramBotToken) : null,
      telegramWebhookSecretCiphertext: next.telegramWebhookSecret ? encryptSecret(next.telegramWebhookSecret) : null,
      ownerRecoveryPublicUrl: next.ownerRecoveryPublicUrl,
      telegramOwnerChatId: next.telegramOwnerChatId,
    },
  });
}

export async function getRecoveryConfigStatus() {
  const config = await getRecoveryRuntimeConfig();
  return {
    smtp: {
      host: config.emailSmtpHost,
      port: config.emailSmtpPort,
      user: config.emailSmtpUser,
      from: config.emailFrom,
      passwordConfigured: !!config.emailSmtpPassword,
      configured: emailConfigComplete(config),
    },
    telegram: {
      publicUrl: config.ownerRecoveryPublicUrl,
      ownerChatId: config.telegramOwnerChatId,
      botTokenConfigured: !!config.telegramBotToken,
      webhookSecretConfigured: !!config.telegramWebhookSecret,
      configured: telegramConfigComplete(config),
    },
  };
}
