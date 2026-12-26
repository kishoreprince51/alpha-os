import { ownerGuard } from "@/lib/auth";
/**
 * Telegram integration — status (token always masked), connect, configure,
 * test. The bot token is stored server-side only and never returned raw.
 */
import { db } from "@/lib/db";
import { telegramStatus, telegramConnect, telegramConfigure, sendTelegram, telegramConfigureInbound, telegramInboundStatus } from "@/lib/telegram";
import { tgPollerStatus } from "@/lib/office/tg-inbound";
import { ok, fail, handleError, readJson } from "@/lib/api";
import { audit } from "@/lib/audit";
export const runtime = "nodejs"; // Prisma + Python engine require Node APIs

export const dynamic = "force-dynamic";

export async function GET() {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const [status, deliveries] = await Promise.all([
      telegramStatus(),
      db.telegramDelivery.findMany({ orderBy: { createdAt: "desc" }, take: 12 }),
    ]);
    return ok({
      status,
      deliveries: deliveries.map((d) => ({
        id: d.id, kind: d.kind, status: d.status, error: d.error,
        text: d.text.slice(0, 160), createdAt: d.createdAt.toISOString(),
      })),
    });
  } catch (e) {
    return handleError(e);
  }
}

export async function POST(req: Request) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const body = await readJson(req);
    const action = String(body.action ?? "");

    if (action === "connect") {
      const botToken = String(body.botToken ?? "").trim();
      const chatId = String(body.chatId ?? "").trim();
      if (!/^\d{6,}:[A-Za-z0-9_-]{20,}$/.test(botToken)) {
        return fail("BAD_INPUT", "bot token must look like 123456789:AAF...", 422);
      }
      if (!/^-?\d{5,}$/.test(chatId)) {
        return fail("BAD_INPUT", "chat id must be numeric (get it from @userinfobot)", 422);
      }
      try {
        const { username } = await telegramConnect(botToken, chatId);
        await audit("USER", "TELEGRAM_CONNECT", "TelegramConfig", "singleton", `Connected @${username}`, {});
        return ok({ status: await telegramStatus(), username });
      } catch (e: any) {
        return fail("TELEGRAM_CONNECT_FAILED", String(e.message ?? e), 400);
      }
    }

    if (action === "configure") {
      const status = await telegramConfigure({
        enabled: body.enabled != null ? !!body.enabled : undefined,
        quietStartH: body.quietStartH != null ? Number(body.quietStartH) : undefined,
        quietEndH: body.quietEndH != null ? Number(body.quietEndH) : undefined,
        minGapMin: body.minGapMin != null ? Number(body.minGapMin) : undefined,
      });
      return ok({ status });
    }

    if (action === "test") {
      const res = await sendTelegram("TEST",
        "🧪 Project Alpha — CEO channel test. If you can read this, the office can reach you. (Research notifications only — never order execution.)");
      return ok({ delivery: res });
    }

    if (action === "disconnect") {
      // Revoke the stored credential on disconnect; reconnect requires a fresh token.
      await db.telegramConfig.update({ where: { id: "singleton" }, data: { enabled: false, pollEnabled: false, botToken: null, botUsername: null } });
      await audit("USER", "TELEGRAM_DISCONNECT", "TelegramConfig", "singleton", "Disconnected Telegram bot and cleared stored token", {});
      return ok({ status: await telegramStatus() });
    }

    // ── Alpha 3.0: two-way channel configuration ──
    if (action === "configure_inbound") {
      try {
        const status = await telegramConfigureInbound({
          ownerUserId: body.ownerUserId != null ? String(body.ownerUserId) : undefined,
          pollEnabled: body.pollEnabled != null ? !!body.pollEnabled : undefined,
          approvalTtlMin: body.approvalTtlMin != null ? Number(body.approvalTtlMin) : undefined,
        });
        await audit("USER", "TELEGRAM_INBOUND_CONFIGURED", "TelegramConfig", "singleton",
          `Inbound channel updated (poll ${status.pollEnabled ? "on" : "off"}, owner id ${status.ownerUserIdConfigured ? "set" : "cleared"})`, {});
        return ok({ inbound: status });
      } catch (e: any) {
        return fail("BAD_INPUT", String(e.message ?? e), 422);
      }
    }

    if (action === "inbound_status") {
      return ok({ inbound: await telegramInboundStatus(), poller: tgPollerStatus() });
    }

    if (action === "inbound_log") {
      const log = await db.telegramInbound.findMany({ orderBy: { createdAt: "desc" }, take: 30 });
      return ok({
        entries: log.map((l) => ({
          updateId: l.updateId, fromName: l.fromName, fromUserIdMasked: `…${l.fromUserId.slice(-3)}`,
          kind: l.kind, text: l.text?.slice(0, 200) ?? null, callbackData: l.callbackData,
          routed: l.routed, handled: l.handled, response: l.response?.slice(0, 300) ?? null,
          createdAt: l.createdAt.toISOString(),
        })),
      });
    }

    return fail("BAD_INPUT", "action must be connect | configure | test | disconnect | configure_inbound | inbound_status | inbound_log", 422);
  } catch (e) {
    return handleError(e);
  }
}
