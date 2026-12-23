import { ownerGuard } from "@/lib/auth";
import { db } from "@/lib/db";
import { ok, handleError } from "@/lib/api";
export const runtime = "nodejs"; // Prisma + Python engine require Node APIs

export async function GET(req: Request) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const url = new URL(req.url);
    const limit = Math.min(Number(url.searchParams.get("limit") || 60), 200);
    const actor = url.searchParams.get("actor");
    const entries = await db.auditLog.findMany({
      where: actor ? { actor } : {},
      orderBy: { ts: "desc" },
      take: limit,
    });
    return ok({
      entries: entries.map((e) => ({
        id: e.id, ts: e.ts, actor: e.actor, action: e.action, entity: e.entity,
        entityId: e.entityId, summary: e.summary, details: JSON.parse(e.detailsJson || "{}"),
      })),
      note: "Append-only audit trail. Entries are never updated or deleted by the application.",
    });
  } catch (e) {
    return handleError(e);
  }
}
