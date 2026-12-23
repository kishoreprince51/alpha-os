import { ownerGuard } from "@/lib/auth";
import { agentDetail } from "@/lib/office/state";
import { fail, handleError } from "@/lib/api";
export const runtime = "nodejs"; // Prisma + Python engine require Node APIs

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const { id } = await params;
    const detail = await agentDetail(id);
    if (!detail) return fail("AGENT_NOT_FOUND", `no roster entry for ${id}`, 404);
    return Response.json({ ok: true, data: detail }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return handleError(e);
  }
}
