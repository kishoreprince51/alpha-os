import { ownerGuard } from "@/lib/auth";
import { db } from "@/lib/db";
import { ok, handleError } from "@/lib/api";
export const runtime = "nodejs"; // Prisma + Python engine require Node APIs

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const url = new URL(req.url);
    const kind = url.searchParams.get("kind");
    const limit = Math.min(parseInt(url.searchParams.get("limit") ?? "40", 10) || 40, 100);
    const posts = await db.noticeboardPost.findMany({
      where: kind ? { kind } : undefined,
      orderBy: [{ pinned: "desc" }, { createdAt: "desc" }],
      take: limit,
    });
    return ok({
      posts: posts.map((p) => ({
        id: p.id, kind: p.kind, title: p.title, body: p.body, source: p.source,
        dataLabel: p.dataLabel, pinned: p.pinned, createdAt: p.createdAt.toISOString(),
        payload: safe(p.payloadJson),
      })),
    });
  } catch (e) {
    return handleError(e);
  }
}

function safe(s: string): any {
  try { return JSON.parse(s); } catch { return {}; }
}
