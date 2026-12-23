import { ownerGuard } from "@/lib/auth";
import { ok, fail, handleError, readJson } from "@/lib/api";
import { listLessons, transitionLesson, LESSON_STATUSES, type LessonStatus } from "@/lib/learning/lessons";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    const status = new URL(req.url).searchParams.get("status") ?? undefined;
    return ok({ lessons: await listLessons(status) });
  } catch (e) {
    return handleError(e);
  }
}

export async function POST(req: Request) {
  const denied = await ownerGuard();
  if (denied) return denied;
  const body = await readJson(req);
  const status = String(body.status ?? "") as LessonStatus;
  if (!LESSON_STATUSES.includes(status)) return fail("UNKNOWN_STATUS", status, 422);
  try {
    const res = await transitionLesson(String(body.id ?? ""), status, String(body.actor ?? "OWNER_WEB"), body.note);
    return res.ok ? ok(res) : fail(res.error, (res as any).detail ?? "", 409);
  } catch (e) {
    return handleError(e);
  }
}
