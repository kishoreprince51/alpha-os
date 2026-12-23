import { ownerGuard } from "@/lib/auth";
import { computeOfficeState } from "@/lib/office/state";
import { handleError } from "@/lib/api";
export const runtime = "nodejs"; // Prisma + Python engine require Node APIs

export const dynamic = "force-dynamic";

export async function GET() {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const state = await computeOfficeState();
    return Response.json(
      { ok: true, data: state },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (e) {
    return handleError(e);
  }
}
