import { ownerGuard } from "@/lib/auth";
import { askCeo, ceoChatHistory } from "@/lib/office/ceo";
import { ok, fail, handleError, readJson } from "@/lib/api";
export const runtime = "nodejs"; // Prisma + Python engine require Node APIs

export const dynamic = "force-dynamic";

export async function GET() {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    return ok({ history: await ceoChatHistory() });
  } catch (e) {
    return handleError(e);
  }
}

export async function POST(req: Request) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const body = await readJson(req);
    const question = String(body.question ?? "").trim();
    if (!question) return fail("BAD_INPUT", "question required", 422);
    if (question.length > 600) return fail("BAD_INPUT", "question too long (max 600 chars)", 422);
    const res = await askCeo(question);
    // mode/llmError are additive fields: the UI shows an honest warning and a
    // retry when inference did not happen (mode === "FALLBACK").
    return ok({ answer: res.text, citations: res.citations, mode: res.mode, llmError: res.llmError ?? null });
  } catch (e: any) {
    if (String(e.message).startsWith("RATE_LIMITED")) {
      return fail("RATE_LIMITED", "The CEO is busy — please retry in a minute", 429);
    }
    return handleError(e);
  }
}
