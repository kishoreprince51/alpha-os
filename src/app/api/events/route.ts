import { db } from "@/lib/db";
import { ok, handleError, requireOwner } from "@/lib/api";
export const runtime = "nodejs"; // Prisma + Python engine require Node APIs

export async function GET() {
  const denied = await requireOwner();
  if (denied) return denied;
  try {
    const events = await db.economicEvent.findMany({
      where: { eventDate: { gte: new Date(Date.now() - 2 * 24 * 3600 * 1000) } },
      orderBy: { eventDate: "asc" }, take: 40,
    });
    return ok({
      events: events.map((e) => ({
        id: e.id, title: e.title, category: e.category, impact: e.impact,
        eventDate: e.eventDate.toISOString(),
        affectedSectors: JSON.parse(e.affectedSectorsJson || "[]"),
        gapRiskNote: e.gapRiskNote, sourceLabel: e.sourceLabel,
        hoursAway: Math.round((e.eventDate.getTime() - Date.now()) / 3600000),
      })),
      note: "Event impact cannot be predicted with certainty — the calendar is a risk-awareness tool. Source labels applied (MOCK in v1).",
    });
  } catch (e) {
    return handleError(e);
  }
}
