import { NextResponse } from "next/server";
import { isCompanion, companionReply } from "@/lib/companions";

export async function POST(req: Request, ctx: { params: Promise<{ agent: string }> }) {
  const { agent } = await ctx.params;
  const id = agent.toUpperCase();
  if (!isCompanion(id)) return NextResponse.json({ error: "unknown companion" }, { status: 404 });

  let body: any = {};
  try { body = await req.json(); } catch { body = {}; }
  const text = String(body?.text ?? "").trim();
  if (!text) return NextResponse.json({ error: "text is required" }, { status: 400 });

  const channel = String(body?.channel ?? "WEB");

  // Stream the reply in chunks so the UI can render progressively.
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      try {
        const result = await companionReply(id as any, text, channel);
        const chunks = result.reply.match(/.{1,40}/g) ?? [result.reply];
        for (const c of chunks) {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: "chunk", text: c })}\n\n`));
          await new Promise((r) => setTimeout(r, 30));
        }
        controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: "done", source: result.source, id: result.id })}\n\n`));
      } catch (e: any) {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: "error", message: String(e?.message ?? e) })}\n\n`));
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
