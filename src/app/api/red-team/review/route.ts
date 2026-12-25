import { ownerGuard } from "@/lib/auth";
import { ok, fail, handleError, readJson } from "@/lib/api";
import { createRedTeamReview, listRedTeamReviews } from "@/lib/red-team/review-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    const url = new URL(req.url);
    const subjectType = url.searchParams.get("subjectType") ?? undefined;
    const subjectRef = url.searchParams.get("subjectRef") ?? undefined;
    const limit = parseInt(url.searchParams.get("limit") ?? "50", 10);
    const reviews = await listRedTeamReviews({ subjectType, subjectRef, limit });
    return ok({ reviews, count: reviews.length });
  } catch (e) {
    return handleError(e);
  }
}

export async function POST(req: Request) {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    const body = await readJson(req);
    const review = await createRedTeamReview({
      subjectType: String(body.subjectType ?? "recommendation"),
      subjectRef: String(body.subjectRef ?? ""),
      subjectContent: body.subjectContent ?? {},
      originalRecommendation: String(body.originalRecommendation ?? ""),
      evidence: Array.isArray(body.evidence) ? body.evidence : [],
      dataFreshnessHours: body.dataFreshnessHours !== undefined ? Number(body.dataFreshnessHours) : undefined,
      modelEdgeAvailable: body.modelEdgeAvailable !== undefined ? Boolean(body.modelEdgeAvailable) : undefined,
      reviewedBy: body.reviewedBy ? String(body.reviewedBy) : undefined,
    });
    return ok(review);
  } catch (e) {
    return handleError(e);
  }
}