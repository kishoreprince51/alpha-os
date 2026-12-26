/**
 * Telegram Bot API client — the CEO's outbound channel to the owner.
 * Server-only. The bot token lives in the TelegramConfig table and is NEVER
 * returned raw by any API (only a masked hint). Telegram is used for
 * communication only — never for order execution.
 *
 * Setup (TELEGRAM_SETUP.md): create a bot with @BotFather, get the chat id,
 * then connect it in the Office → Telegram panel.
 */
import { db } from "@/lib/db";
import { emit } from "@/lib/office/bus";
import { SecretBoxError } from "@/lib/crypto/field-cipher";
import { readTelegramToken, sealTelegramToken, telegramTokenHint, telegramTokenProtection } from "@/lib/telegram-token";

const API = (process.env.TELEGRAM_API_BASE || "https://api.telegram.org").replace(/\/+$/, ""); // env override enables isolated E2E tests

export type TelegramStatus = {
  configured: boolean;
  enabled: boolean;
  botUsername: string | null;
  chatId: string | null;
  tokenHint: string | null; // e.g. "…7f2a"
  tokenProtection: "NONE" | "ENCRYPTED" | "LEGACY_PLAINTEXT" | "KEY_UNAVAILABLE";
  quietStartH: number;
  quietEndH: number;
  minGapMin: number;
};

async function cfg() {
  return db.telegramConfig.upsert({
    where: { id: "singleton" },
    create: { id: "singleton" },
    update: {},
  });
}

export async function telegramStatus(): Promise<TelegramStatus> {
  const c = await cfg();
  return {
    configured: !!c.botToken && !!c.chatId,
    enabled: c.enabled && !!c.botToken && !!c.chatId,
    botUsername: c.botUsername,
    chatId: c.chatId,
    tokenHint: telegramTokenHint(c.botToken),
    tokenProtection: telegramTokenProtection(c.botToken),
    quietStartH: c.quietStartH,
    quietEndH: c.quietEndH,
    minGapMin: c.minGapMin,
  };
}

async function tg(method: string, token: string, body: object): Promise<any> {
  const res = await fetch(`${API}/bot${token}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.ok) {
    throw new Error(json?.description || `TELEGRAM_HTTP_${res.status}`);
  }
  return json;
}

/** Validate a token+chat pair by calling getMe + sendMessage dry-run style. */
export async function telegramConnect(botToken: string, chatId: string) {
  // Fail closed before any network call when the encryption key is missing.
  const sealedToken = sealTelegramToken(botToken);
  const me = await tg("getMe", botToken, {});
  // verify the chat id actually accepts this bot with a real (quiet) probe
  await tg("sendMessage", botToken, {
    chat_id: chatId,
    text: "Project Alpha CEO office connected. You will receive briefings, alerts and recommendations here.",
  });
  const username: string = me.result?.username ?? "";
  await db.telegramConfig.update({
    where: { id: "singleton" },
    data: { botToken: sealedToken, chatId, botUsername: username, enabled: true },
  });
  return { username };
}

export async function telegramConfigure(opts: {
  enabled?: boolean; quietStartH?: number; quietEndH?: number; minGapMin?: number;
}) {
  const c = await cfg();
  await db.telegramConfig.update({
    where: { id: "singleton" },
    data: {
      ...(opts.enabled != null ? { enabled: opts.enabled } : {}),
      ...(opts.quietStartH != null ? { quietStartH: Math.max(0, Math.min(23, Math.round(opts.quietStartH))) } : {}),
      ...(opts.quietEndH != null ? { quietEndH: Math.max(0, Math.min(23, Math.round(opts.quietEndH))) } : {}),
      ...(opts.minGapMin != null ? { minGapMin: Math.max(1, Math.min(1440, Math.round(opts.minGapMin))) } : {}),
    },
  });
  return telegramStatus();
}

function istHour(): number {
  return parseInt(
    new Date().toLocaleString("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", hour12: false }),
    10,
  );
}

function inQuietHours(startH: number, endH: number): boolean {
  const h = istHour();
  return startH <= endH ? h >= startH && h < endH : h >= startH || h < endH;
}

/**
 * Send the CEO's message. Honors quiet hours + minimum gap; every attempt is
 * logged in TelegramDelivery for auditability. Returns the delivery status.
 */
export async function sendTelegram(kind: string, text: string): Promise<{
  status: "SENT" | "FAILED" | "SKIPPED_QUIET" | "NOT_CONFIGURED" | "THROTTLED";
  error?: string;
}> {
  const c = await cfg();
  const log = async (status: string, error?: string) => {
    await db.telegramDelivery.create({
      data: { chatId: c.chatId ?? "-", kind, text: text.slice(0, 3000), status, error: error?.slice(0, 300) ?? null },
    });
    emit({ type: "telegram", status, kind, ts: new Date().toISOString() });
  };
  if (!c.botToken || !c.chatId || !c.enabled) {
    await log("NOT_CONFIGURED");
    return { status: "NOT_CONFIGURED" };
  }
  let token: string | null;
  try {
    token = readTelegramToken(c.botToken).token;
  } catch (e) {
    const code = e instanceof SecretBoxError ? e.code : "TELEGRAM_TOKEN_UNAVAILABLE";
    await log("FAILED", code);
    return { status: "FAILED", error: code };
  }
  if (!token) {
    await log("NOT_CONFIGURED");
    return { status: "NOT_CONFIGURED" };
  }
  if (inQuietHours(c.quietStartH, c.quietEndH)) {
    await log("SKIPPED_QUIET");
    return { status: "SKIPPED_QUIET" };
  }
  const last = await db.telegramDelivery.findFirst({
    where: { status: "SENT", createdAt: { gte: new Date(Date.now() - c.minGapMin * 60_000) } },
    orderBy: { createdAt: "desc" },
  });
  if (last) {
    await log("THROTTLED");
    return { status: "THROTTLED" };
  }
  try {
    await tg("sendMessage", token, { chat_id: c.chatId, text });
    await log("SENT");
    return { status: "SENT" };
  } catch (e: any) {
    await log("FAILED", String(e.message ?? e));
    return { status: "FAILED", error: String(e.message ?? e) };
  }
}

/** Escape helper for any future HTML-mode messages. */
export function tgEscape(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// ═════════════════════════ Alpha 3.0: two-way channel ═════════════════════════

/** Send with full JSON body (inline keyboards etc). Returns the message id. */
export async function sendTelegramJson(kind: string, text: string, extra: object = {}): Promise<{
  status: "SENT" | "FAILED" | "SKIPPED_QUIET" | "NOT_CONFIGURED" | "THROTTLED";
  error?: string; messageId?: number;
}> {
  const c = await cfg();
  type SendStatus = "SENT" | "FAILED" | "SKIPPED_QUIET" | "NOT_CONFIGURED" | "THROTTLED";
  const log = async (status: SendStatus, error?: string, messageId?: number): Promise<{
    status: SendStatus; error?: string; messageId?: number;
  }> => {
    await db.telegramDelivery.create({
      data: { chatId: c.chatId ?? "-", kind, text: text.slice(0, 3000), status, error: error?.slice(0, 300) ?? null },
    });
    emit({ type: "telegram", status, kind, ts: new Date().toISOString() });
    return { status, error, messageId };
  };
  if (!c.botToken || !c.chatId || !c.enabled) return log("NOT_CONFIGURED");
  let token: string | null;
  try {
    token = readTelegramToken(c.botToken).token;
  } catch (e) {
    return log("FAILED", e instanceof SecretBoxError ? e.code : "TELEGRAM_TOKEN_UNAVAILABLE");
  }
  if (!token) return log("NOT_CONFIGURED");
  // approvals are important: quiet-hours and throttle do not block them
  const isApproval = kind === "APPROVAL";
  if (!isApproval && inQuietHours(c.quietStartH, c.quietEndH)) return log("SKIPPED_QUIET");
  if (!isApproval) {
    const last = await db.telegramDelivery.findFirst({
      where: { status: "SENT", createdAt: { gte: new Date(Date.now() - c.minGapMin * 60_000) } },
      orderBy: { createdAt: "desc" },
    });
    if (last) return log("THROTTLED");
  }
  try {
    const json = await tg("sendMessage", token, { chat_id: c.chatId, text, ...extra });
    return await log("SENT", undefined, json?.result?.message_id);
  } catch (e: any) {
    return log("FAILED", String(e.message ?? e));
  }
}

/** Raw API call used by the inbound worker (getUpdates / answerCallbackQuery
 *  / editMessageReplyMarkup). Never exposed to the client. */
export async function tgApi(method: string, body: object): Promise<any> {
  const c = await cfg();
  if (!c.botToken) throw new Error("TELEGRAM_NOT_CONFIGURED");
  let token: string | null;
  try {
    token = readTelegramToken(c.botToken).token;
  } catch (e) {
    throw new Error(e instanceof SecretBoxError ? e.code : "TELEGRAM_TOKEN_UNAVAILABLE");
  }
  if (!token) throw new Error("TELEGRAM_NOT_CONFIGURED");
  return tg(method, token, body);
}

/** Configure the two-way channel: owner user id + poll switch. */
export async function telegramConfigureInbound(opts: { ownerUserId?: string; pollEnabled?: boolean; approvalTtlMin?: number }) {
  await cfg();
  const data: Record<string, unknown> = {};
  if (opts.ownerUserId != null) {
    const id = opts.ownerUserId.trim();
    if (id && !/^\d{3,20}$/.test(id)) throw new Error("BAD_USER_ID: Telegram user ids are numeric");
    data.ownerUserId = id || null;
  }
  if (opts.pollEnabled != null) data.pollEnabled = !!opts.pollEnabled;
  if (opts.approvalTtlMin != null) data.approvalTtlMin = Math.max(5, Math.min(1440, Math.round(opts.approvalTtlMin)));
  await db.telegramConfig.update({ where: { id: "singleton" }, data });
  return telegramInboundStatus();
}

export async function telegramInboundStatus() {
  const c = await cfg();
  return {
    pollEnabled: !!c.pollEnabled && !!c.botToken,
    ownerUserIdConfigured: !!c.ownerUserId,
    ownerUserIdMasked: c.ownerUserId ? `…${c.ownerUserId.slice(-3)}` : null,
    lastUpdateId: c.lastUpdateId,
    approvalTtlMin: c.approvalTtlMin,
  };
}
