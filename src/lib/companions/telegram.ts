import "server-only";
import { db } from "@/lib/db";
import { companionReply, companionNotify } from "@/lib/companions";
import { readTelegramToken } from "@/lib/telegram-token";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function tgApi(token: string, method: string, params: Record<string, unknown>) {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
  const json = await res.json().catch(() => ({}));
  if (!json?.ok) throw new Error(`TG_${method}_FAILED: ${JSON.stringify(json).slice(0, 200)}`);
  return json.result;
}

export function startCompanionPoller() {
  if ((globalThis as any).__companionPollerStarted) return;
  (globalThis as any).__companionPollerStarted = true;

  (async () => {
    while (true) {
      try {
        const configs = await db.companionBotConfig.findMany({ where: { enabled: true } });
        for (const cfg of configs) {
          try {
            const token = readTelegramToken(cfg.botToken, "companion.botToken").token;
            if (!token) continue;
            const updates = await tgApi(token, "getUpdates", {
              offset: (cfg.lastUpdateId ?? 0) + 1,
              timeout: 5,
              allowed_updates: ["message"],
            });
            for (const upd of updates ?? []) {
              if (upd.update_id <= (cfg.lastUpdateId ?? 0)) continue;
              await db.companionBotConfig.update({ where: { id: cfg.id }, data: { lastUpdateId: upd.update_id } });
              const msg = upd.message;
              if (!msg?.text) continue;
              const fromId = String(msg.from?.id ?? "");
              if (cfg.ownerUserId && fromId !== cfg.ownerUserId) continue;
              const agent = (cfg.agent === "OLLIE" ? "OLLIE" : "FYNN") as "FYNN" | "OLLIE";
              try {
                const result = await companionReply(agent, msg.text, "TELEGRAM");
                await tgApi(token, "sendMessage", {
                  chat_id: msg.chat.id,
                  text: result.reply,
                });
              } catch (e) {
                await tgApi(token, "sendMessage", {
                  chat_id: msg.chat.id,
                  text: `I could not process that right now: ${String((e as Error)?.message ?? e).slice(0, 200)}`,
                }).catch(() => {});
              }
            }
          } catch (e) {
            // skip this bot on error
          }
        }
      } catch {
        // ignore
      }
      await sleep(3000);
    }
  })().catch(() => {});
}
