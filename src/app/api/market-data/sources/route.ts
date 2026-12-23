import { ownerGuard } from "@/lib/auth";
/**
 * MARKET DATA ENGINEERING — Data Provider Centre (screen B).
 * GET  — full provider registry with live enablement + health + last verification.
 * POST — actions:
 *   test   : honest connection test for one provider (records telemetry + task)
 *   sweep  : run the full source-verification sweep workflow
 *   enable : OWNER ONLY. Free providers toggle directly; paid/restricted
 *            providers create an OwnerApproval and only activate on APPROVED.
 *   disable: OWNER ONLY. Always allowed.
 */
import { db } from "@/lib/db";
import { ok, fail, handleError, readJson } from "@/lib/api";
import { audit } from "@/lib/audit";
import { startTask, endTask } from "@/lib/office/store";
import { capabilityById, testProviderConnection } from "@/lib/market-data/registry";
import { loadMdConfig, resolveEnabled } from "@/lib/market-data/config";
import { runSourceSweepNow } from "@/lib/market-data/workflows";
import { composeOwnerApproval } from "@/lib/approvals";
import { updateProviderHealth } from "@/lib/market-data/engine";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const cfg = loadMdConfig();
    const rows = await db.marketDataSource.findMany({ orderBy: { sortOrder: "asc" } });
    const providers = rows.map((s) => {
      const en = resolveEnabled(s.id, cfg);
      const cap = capabilityById(s.id);
      let coverage: any = {};
      try { coverage = JSON.parse(s.coverageJson || "{}"); } catch { /* keep */ }
      return {
        id: s.id,
        name: s.name,
        category: s.category,
        adapterFile: s.adapterFile,
        transport: cap?.transport ?? [],
        enabled: s.enabled && en.enabled, // DB row AND env policy must both allow
        envEnabled: en.enabled,
        runtimeReason: en.reason,
        authRequired: s.authRequired,
        authStatus: en.authStatus,
        isFree: s.isFree,
        requiresOwnerApproval: s.requiresOwnerApproval,
        coverage: {
          exchanges: cap?.exchanges ?? coverage.exchanges ?? [],
          dataTypes: cap?.dataTypes ?? coverage.dataTypes ?? [],
          historicalDepth: cap?.historicalDepth ?? coverage.historicalDepth ?? "",
        },
        latencyClass: s.latencyClass,
        rateLimitNote: s.rateLimitNote,
        docsUrl: s.docsUrl,
        integrationStatus: s.integrationStatus,
        permissionCategory: s.permissionCategory,
        licenceNote: s.licenceNote,
        lastVerifiedAt: s.lastVerifiedAt?.toISOString() ?? null,
        lastVerifyResult: s.lastVerifyResult,
        healthScore: s.healthScore,
        notes: s.notes,
      };
    });
    const recent = await db.marketDataFeedEvent.findMany({ orderBy: { createdAt: "desc" }, take: 15 });
    return ok({ providers, recentEvents: recent.map(feedEventView), mode: cfg.mode });
  } catch (e) {
    return handleError(e);
  }
}

export async function POST(req: Request) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const body = await readJson(req);
    const action = String(body.action ?? "");

    if (action === "test") {
      const id = String(body.provider ?? "");
      const cap = capabilityById(id);
      if (!cap) return fail("BAD_REQUEST", "unknown provider", 422);
      const t = await startTask("API_INTEGRATION_AGENT", "PROVIDER_TEST", `Connection test — ${cap.name}`);
      const result = await testProviderConnection(id);
      await db.marketDataSource.update({
        where: { id },
        data: {
          lastVerifiedAt: new Date(),
          lastVerifyResult: `${result.ok ? "OK" : "FAIL"}: ${result.detail}`.slice(0, 300),
        },
      }).catch(() => {});
      await endTask(t.id, result.ok ? "COMPLETED" : "FAILED", result);
      await updateProviderHealth(id).catch(() => {});
      await audit("USER", "MD_PROVIDER_TEST", "MarketDataSource", id, `Manual connection test ${id}: ${result.ok ? "OK" : "FAIL"}`, { detail: result.detail });
      return ok({ provider: id, ...result });
    }

    if (action === "sweep") {
      const res = await runSourceSweepNow("MANUAL_WEB");
      return ok(res);
    }

    if (action === "enable" || action === "disable") {
      const id = String(body.provider ?? "");
      const cap = capabilityById(id);
      if (!cap) return fail("BAD_REQUEST", "unknown provider", 422);
      const enabling = action === "enable";

      if (enabling && cap.requiresOwnerApproval) {
        // Paid vendor / new credentials — Owner approval MANDATORY.
        const pending = await db.ownerApproval.findFirst({
          where: { kind: "DATA_PROVIDER", refId: id, status: "PENDING" },
        });
        if (pending) {
          return ok({ status: "PENDING_APPROVAL", approvalId: pending.approvalId, note: "An approval request is already waiting for the Owner." });
        }
        const approval = await composeOwnerApproval({
          kind: "DATA_PROVIDER",
          refId: id,
          title: `Activate paid provider: ${cap.name}`,
          summary: `The Market Data Engineering manager recommends evaluating ${cap.name}. Activation requires new external credentials (${cap.authRequired ? "authentication required" : "see provider"}), a paid subscription and the applicable access agreement. Credentials must be provided via environment variables by the Owner. Approving does NOT activate the provider by itself — it permits configuration once credentials exist.`,
          payload: { provider: id, capability: cap },
          ttlMin: 60,
        });
        await audit("USER", "MD_PROVIDER_APPROVAL_REQUESTED", "MarketDataSource", id, `Owner approval requested for enabling ${id}`, { approvalId: approval.approvalId });
        return ok({ status: "PENDING_APPROVAL", ...approval });
      }

      const envAllows = resolveEnabled(id).enabled;
      if (enabling && !envAllows) {
        return fail("POLICY_BLOCKED", "the environment policy (zero-budget mode) does not allow enabling this provider — set its ENABLE_* variable first", 409);
      }
      await db.marketDataSource.update({ where: { id }, data: { enabled: enabling } });
      await audit("USER", enabling ? "MD_PROVIDER_ENABLED" : "MD_PROVIDER_DISABLED", "MarketDataSource", id, `${enabling ? "Enabled" : "Disabled"} provider ${id}`, {});
      return ok({ status: enabling ? "ENABLED" : "DISABLED", provider: id });
    }

    return fail("BAD_REQUEST", "supported: test | sweep | enable | disable", 422);
  } catch (e) {
    return handleError(e);
  }
}

function feedEventView(e: any) {
  return { id: e.id, sourceId: e.sourceId, kind: e.kind, endpoint: e.endpoint, status: e.status, latencyMs: e.latencyMs, detail: e.detail, at: e.createdAt.toISOString() };
}
