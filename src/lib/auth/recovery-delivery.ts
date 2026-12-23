import { createTransport, type Transporter } from "nodemailer";
import { isIP } from "node:net";
import { timingSafeEqual } from "node:crypto";

export type RecoveryChannel = "EMAIL" | "TELEGRAM";
export type RecoveryPurpose = "EMAIL_ENROLLMENT" | "PASSWORD_RESET";

export class RecoveryDeliveryError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "RecoveryDeliveryError";
  }
}

export type SmtpConfig = {
  host: string;
  port: number;
  user: string;
  password: string;
  from: string;
};

function smtpConfig(): SmtpConfig | null {
  const host = process.env.EMAIL_SMTP_HOST?.trim();
  const port = Number(process.env.EMAIL_SMTP_PORT);
  const user = process.env.EMAIL_SMTP_USER?.trim();
  const password = process.env.EMAIL_SMTP_PASSWORD;
  const from = process.env.EMAIL_FROM?.trim();
  if (!host || !Number.isInteger(port) || port < 1 || port > 65535 || !user || !password || !from) return null;
  return { host, port, user, password, from };
}

export function emailRecoveryConfigured(): boolean {
  return !!smtpConfig();
}

function createSmtpTransport(config: SmtpConfig): Transporter {
  return createTransport({
    host: config.host,
    port: config.port,
    secure: config.port === 465,
    requireTLS: config.port !== 465,
    auth: { user: config.user, pass: config.password },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
    tls: { minVersion: "TLSv1.2" },
  });
}

function smtpErrorCode(error: unknown): string {
  const code = (error as { code?: unknown })?.code;
  return typeof code === "string" && /^[A-Z0-9_]{2,40}$/.test(code) ? code : "SMTP_CONNECTION_FAILED";
}

export async function checkEmailSmtp(
  createTransportOverride?: (config: SmtpConfig) => Pick<Transporter, "verify" | "close">,
): Promise<{ configured: boolean; healthy: boolean; code: string | null }> {
  const config = smtpConfig();
  if (!config) return { configured: false, healthy: false, code: "SMTP_NOT_CONFIGURED" };
  const transport = (createTransportOverride ?? createSmtpTransport)(config);
  try {
    await transport.verify();
    return { configured: true, healthy: true, code: null };
  } catch (error) {
    return { configured: true, healthy: false, code: smtpErrorCode(error) };
  } finally {
    transport.close();
  }
}

function emailContent(code: string, purpose: RecoveryPurpose): { subject: string; text: string; html: string } {
  const subject = purpose === "PASSWORD_RESET" ? "Your Alpha OS password recovery code" : "Verify your Alpha OS recovery email";
  const action = purpose === "PASSWORD_RESET" ? "reset your owner password" : "verify this recovery email";
  return {
    subject,
    text: `Your Alpha OS code to ${action} is ${code}. It expires in 5 minutes. If you did not request this code, ignore this email.`,
    html: `<div style="margin:0;background:#080d18;padding:32px;font-family:Arial,sans-serif;color:#e8f0fa"><div style="max-width:520px;margin:auto;border:1px solid #26354a;background:#111c2d;padding:28px"><p style="color:#19bdeb;font-weight:bold;letter-spacing:.12em">ALPHA OS</p><h1 style="font-size:22px">Recovery verification</h1><p>Use this code to ${action}:</p><p style="font-size:32px;font-weight:bold;letter-spacing:.2em;color:#35d49a">${code}</p><p>This code expires in 5 minutes and can be used once. If you did not request it, ignore this email.</p><hr style="border:0;border-top:1px solid #26354a"><p style="font-size:12px;color:#91a2b8">Project Alpha owner security · Research platform only</p></div></div>`,
  };
}

export async function sendRecoveryEmail(
  destination: string,
  code: string,
  purpose: RecoveryPurpose,
  createTransportOverride?: (config: SmtpConfig) => Pick<Transporter, "sendMail" | "close">,
): Promise<void> {
  const config = smtpConfig();
  if (!config) throw new RecoveryDeliveryError("SMTP_NOT_CONFIGURED", "SMTP is not configured");
  const transport = (createTransportOverride ?? createSmtpTransport)(config);
  const content = emailContent(code, purpose);
  try {
    await transport.sendMail({
      from: { name: "Alpha OS", address: config.from },
      to: destination,
      subject: content.subject,
      text: content.text,
      html: content.html,
    });
  } catch (error) {
    throw new RecoveryDeliveryError(smtpErrorCode(error), "SMTP could not deliver the recovery email");
  } finally {
    transport.close();
  }
}

function telegramToken(): string | null {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  return token && /^\d{6,}:[A-Za-z0-9_-]{20,}$/.test(token) ? token : null;
}

export function telegramRecoveryConfigured(): boolean {
  return !!telegramToken()
    && !!process.env.TELEGRAM_WEBHOOK_SECRET
    && !!process.env.OWNER_RECOVERY_PUBLIC_URL;
}

export function telegramOtpDeliveryConfigured(): boolean {
  return !!telegramToken();
}

function telegramApiBase(): string {
  const override = process.env.TELEGRAM_API_BASE?.trim();
  if (override && process.env.NODE_ENV === "test") return override.replace(/\/+$/, "");
  return "https://api.telegram.org";
}

export async function recoveryTelegramApi(method: string, body: Record<string, unknown>): Promise<any> {
  const token = telegramToken();
  if (!token) throw new RecoveryDeliveryError("TELEGRAM_NOT_CONFIGURED", "Recovery Telegram bot is not configured");
  const response = await fetch(`${telegramApiBase()}/bot${token}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  }).catch(() => {
    throw new RecoveryDeliveryError("TELEGRAM_UNAVAILABLE", "Telegram Bot API is unavailable");
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.ok) {
    const code = Number(result?.error_code);
    if (code === 403) throw new RecoveryDeliveryError("TELEGRAM_BOT_NOT_STARTED", "Start the recovery bot in a private chat before pairing");
    throw new RecoveryDeliveryError("TELEGRAM_API_FAILED", "Telegram Bot API rejected the recovery request");
  }
  return result;
}

export function recoveryWebhookUrl(): string {
  const publicUrl = process.env.OWNER_RECOVERY_PUBLIC_URL?.trim();
  if (!publicUrl) throw new RecoveryDeliveryError("TELEGRAM_WEBHOOK_URL_REQUIRED", "Set OWNER_RECOVERY_PUBLIC_URL to the public HTTPS address of this app");
  let url: URL;
  try {
    url = new URL(publicUrl);
  } catch {
    throw new RecoveryDeliveryError("TELEGRAM_WEBHOOK_URL_INVALID", "OWNER_RECOVERY_PUBLIC_URL must be a valid public HTTPS URL");
  }
  const host = url.hostname.toLowerCase();
  const address = host.replace(/^\[|\]$/g, "");
  const privateIpv4 = /^10\.|^127\.|^169\.254\.|^192\.168\.|^172\.(1[6-9]|2\d|3[01])\./.test(address);
  const privateIpv6 = address === "::1" || address.startsWith("fc") || address.startsWith("fd") || address.startsWith("fe80:");
  if (
    url.protocol !== "https:"
    || !host
    || host === "localhost"
    || host.endsWith(".localhost")
    || host.endsWith(".local")
    || (isIP(address) !== 0 && (privateIpv4 || privateIpv6))
  ) {
    throw new RecoveryDeliveryError("TELEGRAM_WEBHOOK_URL_INVALID", "OWNER_RECOVERY_PUBLIC_URL must use public HTTPS");
  }
  url.pathname = `${url.pathname.replace(/\/+$/, "")}/api/auth/recovery/telegram/webhook`;
  url.search = "";
  url.hash = "";
  return url.toString();
}

export async function prepareRecoveryTelegramWebhook(): Promise<string> {
  if (!telegramRecoveryConfigured()) {
    throw new RecoveryDeliveryError("TELEGRAM_NOT_CONFIGURED", "Set the recovery bot token, webhook secret and public HTTPS URL");
  }
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET!;
  if (!/^[A-Za-z0-9_-]{32,256}$/.test(secret)) {
    throw new RecoveryDeliveryError("TELEGRAM_WEBHOOK_SECRET_INVALID", "TELEGRAM_WEBHOOK_SECRET must be 32–256 URL-safe characters");
  }
  const webhookUrl = recoveryWebhookUrl();
  const bot = await recoveryTelegramApi("getMe", {});
  const username = bot.result?.username;
  if (typeof username !== "string" || !/^[A-Za-z0-9_]{5,32}$/.test(username)) {
    throw new RecoveryDeliveryError("TELEGRAM_BOT_INVALID", "Telegram did not return a valid recovery bot username");
  }
  await recoveryTelegramApi("setWebhook", {
    url: webhookUrl,
    secret_token: secret,
    allowed_updates: ["message"],
  });
  return username;
}

export async function sendRecoveryTelegram(chatId: string, code: string, purpose: RecoveryPurpose): Promise<void> {
  const action = purpose === "PASSWORD_RESET" ? "reset your Alpha OS owner password" : "verify this recovery channel";
  await recoveryTelegramApi("sendMessage", {
    chat_id: chatId,
    text: `Alpha OS recovery code to ${action}: ${code}\nExpires in 5 minutes. Use it once. If you did not request it, ignore this message.`,
    disable_web_page_preview: true,
  });
}

export async function sendRecoveryCode(
  channel: RecoveryChannel,
  destination: string,
  code: string,
  purpose: RecoveryPurpose,
): Promise<void> {
  if (channel === "EMAIL") return sendRecoveryEmail(destination, code, purpose);
  return sendRecoveryTelegram(destination, code, purpose);
}

export function recoveryWebhookSecretMatches(received: string | null): boolean {
  const expected = process.env.TELEGRAM_WEBHOOK_SECRET ?? "";
  if (!received || !/^[A-Za-z0-9_-]{32,256}$/.test(expected)) return false;
  const a = Buffer.from(received);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
