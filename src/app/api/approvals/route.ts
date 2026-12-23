import { ownerGuard } from "@/lib/auth";
/**
 * APPROVAL CENTRE API — pending + recent Owner approvals, and the web decide
 * action (same validation path as the Telegram buttons: expiry, replay
 * protection, full audit). The CEO advises; only the Owner authorises.
 */
import { ok, fail, handleError, readJson } from "@/lib/api";
import { approvalsView, decideOwnerApproval, type Decision } from "@/lib/approvals";
import { decideUpgradeProposal } from "@/lib/skills/lifecycle";
import { applyDataProviderApproval } from "@/lib/market-data/approval-routing";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DECISIONS: readonly Decision[] = ["APPROVED", "REJECTED", "INFO_REQUESTED", "DEFERRED"];

export async function GET() {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    return ok(await approvalsView());
  } catch (e) {
    return handleError(e);
  }
}

export async function POST(req: Request) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const body = await readJson(req);
    if (body.action !== "decide") return fail("BAD_INPUT", "supported: { action: 'decide', approvalId, decision }", 422);
    const approvalId = String(body.approvalId ?? "").toUpperCase();
    const decision = String(body.decision ?? "") as Decision;
    if (!/^AP-[A-Z0-9]{6}$/.test(approvalId)) return fail("BAD_INPUT", "approvalId must look like AP-XXXXXX", 422);
    if (!DECISIONS.includes(decision)) return fail("BAD_INPUT", `decision must be one of ${DECISIONS.join("|")}`, 422);
    const r = await decideOwnerApproval(approvalId, decision, "OWNER_WEB", body.note ? String(body.note) : undefined);
    if (!r.ok) {
      const status = r.code === "NOT_FOUND" ? 404 : r.code === "EXPIRED" ? 410 : 409;
      return fail(r.code, `approval ${approvalId}: ${r.code.toLowerCase().replace(/_/g, " ")}`, status);
    }
    // route the decision to the affected workflow (skill upgrades deploy here)
    const upgraded = await decideUpgradeProposal(approvalId, decision, "OWNER_WEB", body.note ? String(body.note) : undefined);
    // route DATA_PROVIDER approvals (paid provider activation)
    const dataProvider = await applyDataProviderApproval(approvalId, decision);
    return ok({ decided: true, approval: r.approval, routed: upgraded ? "SKILL_UPGRADE" : dataProvider ? "DATA_PROVIDER" : "GENERIC" });
  } catch (e) {
    return handleError(e);
  }
}
