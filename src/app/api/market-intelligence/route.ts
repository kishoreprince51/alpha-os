import { ownerGuard } from "@/lib/auth";
import { db } from "@/lib/db";
import { ok, fail, handleError, readJson } from "@/lib/api";
import { audit } from "@/lib/audit";
import { runEngine } from "@/lib/engine";
import {
  REPORT_KINDS, computeMarketIntel, loadFnoSnapshot, istDayKey, type ReportKind,
} from "@/lib/market-intel/service";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Unified Market Intelligence (Module D).
 * GET: index overview, breadth, highs/lows, volume participation, sectors,
 *      regime (confidence/methodology/historical validation), honest
 *      institutional-activity status and recent reports.
 * POST { kind }: generate a deterministic report, persist it, and post it to
 *      the office noticeboard so the AI CEO / committee can consume it. */

export async function GET() {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const [intel, reports] = await Promise.all([
      computeMarketIntel(),
      db.marketReport.findMany({
        orderBy: { generatedAt: "desc" }, take: 8,
        select: { id: true, kind: true, title: true, dayKey: true, dataLabel: true, generatedAt: true },
      }),
    ]);
    return ok({ intel, reports, reportKinds: REPORT_KINDS });
  } catch (e) {
    return handleError(e);
  }
}

export async function POST(req: Request) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const body = await readJson(req);
    const kind = String(body.kind || "").toUpperCase() as ReportKind;
    if (!(REPORT_KINDS as readonly string[]).includes(kind)) {
      return fail("BAD_REQUEST", `kind must be one of: ${REPORT_KINDS.join(", ")}`);
    }
    const intel = await computeMarketIntel();
    const fno = kind === "FNO_POSITIONING" ? await loadFnoSnapshot() : null;
    const report = await runEngine<any>("market.report", { kind, intel, fno }, 30_000);

    const saved = await db.marketReport.create({
      data: {
        kind,
        dayKey: istDayKey(),
        title: String(report.title ?? kind),
        body: String(report.body ?? ""),
        dataJson: JSON.stringify({
          data_label: report.data_label,
          sections_present: report.sections_present ?? [],
          lookback: intel?.lookback ?? null,
        }).slice(0, 50_000),
        dataLabel: String(report.data_label ?? "DERIVED_FROM_LOCAL_BARS"),
      },
    });

    // Feed the AI office (CEO / investment committee) via the office noticeboard.
    let noticeboardId: string | null = null;
    try {
      const post = await db.noticeboardPost.create({
        data: {
          kind: "RESEARCH",
          title: `Market report: ${saved.title}`,
          body: String(report.body ?? "").slice(0, 12_000),
          payloadJson: JSON.stringify({
            reportId: saved.id, reportKind: kind,
            dataLabel: saved.dataLabel, generatedAt: saved.generatedAt,
          }),
          source: "SYSTEM",
          dataLabel: "SIMULATED",
        },
      });
      noticeboardId = post.id;
    } catch { /* noticeboard delivery is best-effort; report is already saved */ }

    await audit("USER", "MARKET_REPORT_GENERATED", "MarketReport", saved.id,
      `${saved.title} (${kind}) generated from local bars; data label ${saved.dataLabel}`, { noticeboardId });

    return ok({ report: { ...report, id: saved.id, generatedAt: saved.generatedAt }, noticeboardId });
  } catch (e) {
    return handleError(e);
  }
}
