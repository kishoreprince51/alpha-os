import { ownerGuard } from "@/lib/auth";
import { ok, handleError } from "@/lib/api";
export const runtime = "nodejs"; // Prisma + Python engine require Node APIs

/** RISK ALERT CENTER — merges the deterministic halt evaluator (daily loss /
 * weekly drawdown / consecutive losses), the portfolio exposure breaches and
 * the recent RiskEvent stream into one alert feed for the desk. */
export async function GET() {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const { haltCheck, getRiskConfig } = await import("@/lib/risklib");
    const { exposureDashboard } = await import("@/lib/decision");
    const { db } = await import("@/lib/db");
    const cfg = await getRiskConfig();
    const halt = await haltCheck();
    let exposure: any = null;
    let exposureError: string | null = null;
    try {
      exposure = await exposureDashboard();
    } catch (e) {
      exposureError = String((e as Error).message).slice(0, 200);
    }
    const events = await db.riskEvent.findMany({ orderBy: { ts: "desc" }, take: 30 });
    const alerts: Array<Record<string, unknown>> = [];
    if (cfg.killSwitch) {
      alerts.push({ code: "KILL_SWITCH_ENGAGED", severity: "CRITICAL",
                    message: `kill switch engaged: ${cfg.killSwitchReason ?? "manual"}` });
    }
    if (halt?.should_halt) {
      alerts.push({ code: "AUTO_HALT_CONDITION", severity: "CRITICAL",
                    message: `halt conditions met: ${(halt.reasons ?? []).join(", ")}` });
    }
    if (exposure?.breaches?.length) {
      for (const b of exposure.breaches) {
        alerts.push({ code: `EXPOSURE_${b.code}`, severity: b.code === "PRICE_UNAVAILABLE" ? "WARNING" : "CRITICAL",
                      message: JSON.stringify(b).slice(0, 240) });
      }
    }
    const openRiskPct = exposure?.open_risk_pct_of_equity ?? null;
    if (openRiskPct != null && openRiskPct > 15) {
      alerts.push({ code: "OPEN_RISK_HIGH", severity: "WARNING",
                    message: `total open risk ${openRiskPct}% of equity above the 15% ceiling` });
    }
    return ok({
      alerts, killSwitch: cfg.killSwitch, halt: halt,
      exposureSummary: exposure ? { gross_exposure_pct: exposure.gross_exposure_pct,
                                    net_exposure_pct: exposure.net_exposure_pct,
                                    open_risk_pct_of_equity: exposure.open_risk_pct_of_equity,
                                    position_count: exposure.position_count }
                                : { error: exposureError },
      recentEvents: events,
      note: "alerts are computed from the deterministic engine + the ledger; nothing here is a demo value",
    });
  } catch (e) {
    return handleError(e);
  }
}
