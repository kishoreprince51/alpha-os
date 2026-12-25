import { NextResponse } from "next/server";
import { bindTelegramPairing, trustedRecoveryIp } from "@/lib/auth/recovery-service";
import { recoveryWebhookSecretMatches } from "@/lib/auth/recovery-delivery";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type TelegramUpdate = {
  message?: {
    text?: string;
    chat?: { id?: number; type?: string };
  };
};

async function readBoundedBody(req: Request, maxBytes: number): Promise<string | null> {
  const declaredLength = Number(req.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) return null;
  if (!req.body) return "";

  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > maxBytes) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))).toString("utf8");
}

export async function POST(req: Request) {
  try {
    if (!await recoveryWebhookSecretMatches(req.headers.get("x-telegram-bot-api-secret-token"))) {
      return NextResponse.json({ ok: false }, { status: 403, headers: { "cache-control": "no-store" } });
    }
  } catch {
    console.error("[auth-recovery] Telegram webhook configuration unavailable");
    return NextResponse.json({ ok: false }, { status: 503, headers: { "cache-control": "no-store" } });
  }

  const raw = await readBoundedBody(req, 8_192);
  if (raw === null) {
    return NextResponse.json({ ok: false }, { status: 413, headers: { "cache-control": "no-store" } });
  }

  let update: TelegramUpdate;
  try {
    update = JSON.parse(raw) as TelegramUpdate;
  } catch {
    return NextResponse.json({ ok: false }, { status: 400, headers: { "cache-control": "no-store" } });
  }

  const message = update.message;
  const match = typeof message?.text === "string"
    ? message.text.match(/^\/start(?:@\w+)?\s+([A-Za-z0-9_-]{59})$/)
    : null;
  if (!match || !message?.chat || !Number.isSafeInteger(message.chat.id) || !message.chat.type) {
    return NextResponse.json({ ok: true }, { headers: { "cache-control": "no-store" } });
  }

  try {
    await bindTelegramPairing({
      payload: match[1],
      chatId: String(message.chat.id),
      chatType: message.chat.type,
      ip: trustedRecoveryIp(req.headers),
    });
    return NextResponse.json({ ok: true }, { headers: { "cache-control": "no-store" } });
  } catch {
    console.error("[auth-recovery] Telegram pairing webhook could not be processed");
    return NextResponse.json({ ok: false }, { status: 503, headers: { "cache-control": "no-store" } });
  }
}
