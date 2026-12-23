import { ownerGuard } from "@/lib/auth";
import { db } from "@/lib/db";
import { ok, fail, handleError, readJson } from "@/lib/api";
import { runCommittee } from "@/lib/orchestrator";
import { audit } from "@/lib/audit";
import { getRiskConfig } from "@/lib/risklib";
export const runtime = "nodejs"; // Prisma + Python engine require Node APIs

export async function GET() {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const sessions = await db.committeeSession.findMany({
      orderBy: { startedAt: "desc" }, take: 30,
      select: {
        id: true, symbol: true, scope: true, status: true, mode: true, decision: true,
        startedAt: true, finishedAt: true, durationMs: true, llmCalls: true, error: true,
        title: true, meetingType: true, triggeredBy: true,
      },
    });
    return ok({ sessions });
  } catch (e) {
    return handleError(e);
  }
}

export async function POST(req: Request) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const body = await readJson(req);
    const cfg = await getRiskConfig();
    if (cfg.killSwitch) {
      return fail("KILL_SWITCH_ENGAGED", `Research actions blocked by kill switch: ${cfg.killSwitchReason}`, 423);
    }
    const symbol = body.symbol ? String(body.symbol).toUpperCase() : undefined;
    const t0 = Date.now();
    const res = await runCommittee(symbol, "SINGLE");
    await audit("USER", "COMMITTEE_RUN", "CommitteeSession", res.sessionId,
      `Committee run for ${symbol ?? "scan-top"} → ${res.decision} in ${Date.now() - t0}ms`, {});
    return ok(res);
  } catch (e: any) {
    if (String(e.message).startsWith("INSTRUMENT_NOT_FOUND")) return fail("INSTRUMENT_NOT_FOUND", e.message, 404);
    return handleError(e);
  }
}
