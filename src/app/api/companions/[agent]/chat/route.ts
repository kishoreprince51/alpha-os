import { NextResponse } from "next/server";
import { z } from "zod";
import { requireOwner, parseStrictJson } from "@/lib/api";
import { isCompanion, companionReply } from "@/lib/companions";

const bodySchema = z.object({
  text: z.string().trim().min(1).max(4000),
  channel: z.string().trim().regex(/^[A-Z_]{2,20}$/).optional(),
}).strict();

export async function POST(req: Request, ctx: { params: Promise<{ agent: string }> }) {
  const denied = await requireOwner();
  if (denied) return denied;
  const { agent } = await ctx.params;
  const id = agent.toUpperCase();
  if (!isCompanion(id)) return NextResponse.json({ error: "unknown companion" }, { status: 404 });

  const parsed = await parseStrictJson(req, bodySchema);
  if (!parsed.ok) return parsed.response;
  const text = parsed.data.text;
  const channel = parsed.data.channel ?? "WEB";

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
