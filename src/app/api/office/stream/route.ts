import { ownerGuard } from "@/lib/auth";
/**
 * SSE stream of real office events (agent states, messages, meetings,
 * noticeboard posts). Server → client push; the client falls back to polling
 * /api/office/state if the stream drops. Heartbeat every 25 s keeps proxies
 * from closing the connection.
 */
import { subscribe, type OfficeEvent } from "@/lib/office/bus";
export const runtime = "nodejs"; // Prisma + Python engine require Node APIs

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  const encoder = new TextEncoder();
  let unsubscribe: (() => void) | null = null;
  let heartbeat: NodeJS.Timeout | null = null;

  const stream = new ReadableStream({
    start(controller) {
      const send = (e: OfficeEvent) => {
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(e)}\n\n`));
        } catch {
          /* stream closed */
        }
      };
      send({ type: "heartbeat", ts: new Date().toISOString() });
      unsubscribe = subscribe(send);
      heartbeat = setInterval(() => {
        send({ type: "heartbeat", ts: new Date().toISOString() });
      }, 25_000);
      req.signal.addEventListener("abort", () => {
        unsubscribe?.();
        if (heartbeat) clearInterval(heartbeat);
        try { controller.close(); } catch {}
      });
    },
    cancel() {
      unsubscribe?.();
      if (heartbeat) clearInterval(heartbeat);
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
