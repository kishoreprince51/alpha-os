import { ownerGuard } from "@/lib/auth";
/**
 * DECISION ACCOUNTABILITY LEDGER API — view the permanent decision record and
 * trigger evaluation of matured entries (actual vs expected, from real paper
 * outcomes). History is never rewritten.
 */
import { ok, handleError, readJson } from "@/lib/api";
import { ledgerView, evaluateMaturedDecisions } from "@/lib/ledger";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    return ok({ entries: await ledgerView(40) });
  } catch (e) {
    return handleError(e);
  }
}

export async function POST(req: Request) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const body = await readJson(req);
    if (body.action === "evaluate") {
      return ok(await evaluateMaturedDecisions(20));
    }
    return ok({ note: "GET to view; POST { action: 'evaluate' } to evaluate matured entries" });
  } catch (e) {
    return handleError(e);
  }
}
