import { ownerGuard } from "@/lib/auth";
import { db } from "@/lib/db";
import { ok, handleError } from "@/lib/api";
export const runtime = "nodejs"; // Prisma + Python engine require Node APIs

export async function GET(req: Request) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const url = new URL(req.url);
    const status = url.searchParams.get("status");
    const recs = await db.recommendation.findMany({
      where: status ? { status } : {},
      orderBy: { createdAt: "desc" },
      take: 50,
      include: { instrument: { select: { symbol: true, name: true, sector: true, exchange: true, segment: true } } },
    });
    return ok({
      recommendations: recs.map((r) => {
        const payload = JSON.parse(r.payloadJson);
        return {
          id: r.id,
          symbol: r.instrument.symbol,
          name: r.instrument.name,
          exchange: r.instrument.exchange,
          segment: r.instrument.segment,
          recommendation: r.recommendation,
          strategy: payload.strategy,
          timeframe: payload.timeframe,
          marketPrice: payload.market_price,
          entryZone: payload.entry_zone,
          stopLoss: payload.stop_loss,
          target1: payload.target_1,
          target2: payload.target_2,
          riskReward: payload.risk_reward_ratio,
          positionSize: r.positionSize,
          maxLossEstimate: r.maxLossEstimate,
          confidence: payload.confidence_score,
          dataTimestamp: payload.data_timestamp,
          status: r.status,
          riskWarnings: payload.risk_warnings,
          invalidationConditions: payload.invalidation_conditions,
          finalDecisionReason: payload.final_decision_reason,
          agentsParticipated: payload.agents_participated,
          bullAnalysts: payload.bull_analysts,
          bearAnalysts: payload.bear_analysts,
          committeeMode: payload.committee_mode,
          createdAt: r.createdAt,
        };
      }),
      disclaimer: "AI research output — not investment advice. Not from a SEBI-registered Research Analyst. Simulated fills only.",
    });
  } catch (e) {
    return handleError(e);
  }
}
