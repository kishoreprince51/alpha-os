import { ownerGuard } from "@/lib/auth";
import { db } from "@/lib/db";
import { ok, handleError } from "@/lib/api";
export const runtime = "nodejs"; // Prisma + Python engine require Node APIs

export async function GET(req: Request) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const url = new URL(req.url);
    const q = (url.searchParams.get("q") || "").toUpperCase();
    const instruments = await db.instrument.findMany({
      where: q ? { OR: [{ symbol: { contains: q } }, { name: { contains: q } }] } : {},
      orderBy: { symbol: "asc" },
      select: {
        symbol: true, name: true, exchange: true, segment: true, sector: true,
        hasFno: true, peRatio: true, roe: true, mcapCr: true, yahooSymbol: true,
      },
      take: 100,
    });
    return ok({ instruments, count: instruments.length });
  } catch (e) {
    return handleError(e);
  }
}
