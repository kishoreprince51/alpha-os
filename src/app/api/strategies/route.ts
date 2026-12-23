import { ownerGuard } from "@/lib/auth";
import { db } from "@/lib/db";
import { ok, handleError } from "@/lib/api";
export const runtime = "nodejs"; // Prisma + Python engine require Node APIs

export async function GET() {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const strategies = await db.strategyRecord.findMany({ orderBy: { name: "asc" } });
    return ok({
      strategies: strategies.map((s) => ({
        id: s.id, name: s.name, kind: s.kind, status: s.status,
        params: JSON.parse(s.paramsJson || "{}"), notes: s.notes, validatedAt: s.validatedAt,
      })),
      note: "Scaffold: tournament scoring arrives with the backtesting laboratory (Phase 9). Statuses are real DB records.",
    });
  } catch (e) {
    return handleError(e);
  }
}
