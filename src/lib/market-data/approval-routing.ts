/**
 * DATA-PROVIDER APPROVAL ROUTING — applies Owner decisions on paid-provider
 * activation requests. Approval permits configuration; the provider still
 * needs credentials in the environment before it actually runs (the
 * enablement resolver enforces that independently — no bypass exists).
 */
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { managerMessageToCeo } from "@/lib/approvals";

export async function applyDataProviderApproval(
  approvalId: string,
  decision: string,
): Promise<boolean> {
  const approval = await db.ownerApproval.findUnique({ where: { approvalId } }).catch(() => null);
  if (!approval || approval.kind !== "DATA_PROVIDER") return false;
  const providerId = approval.refId;

  if (decision === "APPROVED") {
    await db.marketDataSource.update({
      where: { id: providerId },
      data: { enabled: true, notes: `Owner approved activation (${approvalId}). Runtime still requires credentials via environment variables.` },
    }).catch(() => {});
    await audit("OWNER", "MD_PROVIDER_APPROVED", "MarketDataSource", providerId, `Owner approved paid provider ${providerId} (${approvalId})`, {});
    await managerMessageToCeo(
      "DATA_ENG_MANAGER", "DATA_ENG",
      `The Owner approved evaluating ${providerId}. The adapter stays inert until credentials are configured in the environment (TRUEDATA_USER/TRUEDATA_TOKEN, GFDL_API_KEY or the market-depth provider settings, as applicable). No subscription was purchased by the department — billing and account setup remain Owner actions.`,
      { approvalId, providerId }, "NORMAL",
    ).catch(() => {});
    return true;
  }
  if (decision === "REJECTED") {
    await db.marketDataSource.update({
      where: { id: providerId },
      data: { enabled: false, notes: `Owner rejected activation (${approvalId}).` },
    }).catch(() => {});
    await audit("OWNER", "MD_PROVIDER_REJECTED", "MarketDataSource", providerId, `Owner rejected paid provider ${providerId} (${approvalId})`, {});
    await managerMessageToCeo(
      "DATA_ENG_MANAGER", "DATA_ENG",
      `The Owner rejected activating ${providerId}. The adapter remains disabled; the free-source pipeline is unaffected.`,
      { approvalId, providerId }, "LOW",
    ).catch(() => {});
    return true;
  }
  return false;
}
