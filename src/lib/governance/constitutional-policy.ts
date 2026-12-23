import "server-only";
import { hasPermission } from "./agent-permissions";
import { audit } from "@/lib/audit";

export type PolicyDecision = { allowed: boolean; reason: string };

export async function checkAction(agentRole: string, action: string, context: Record<string, any> = {}): Promise<PolicyDecision> {
  // Self-permission grant forbidden.
  if (action === "GRANT_PERMISSION" && context.targetAgent === agentRole) {
    await audit("POLICY", "DENIED", "Agent", agentRole, "Self-permission grant forbidden", { action, context }).catch(() => {});
    return { allowed: false, reason: "SELF_PERMISSION_GRANT_FORBIDDEN" };
  }
  // Live authorization only if explicitly permitted.
  if (action === "AUTHORIZE_LIVE_TRADING") {
    const ok = await hasPermission(agentRole, "AUTHORIZE_LIVE_TRADING");
    if (!ok) {
      await audit("POLICY", "DENIED", "Agent", agentRole, "Live authorization not permitted", { action }).catch(() => {});
      return { allowed: false, reason: "LIVE_AUTHORIZATION_NOT_PERMITTED" };
    }
  }
  // Capital modification restricted.
  if (action === "MODIFY_CAPITAL") {
    const ok = await hasPermission(agentRole, "MODIFY_CAPITAL");
    if (!ok) {
      await audit("POLICY", "DENIED", "Agent", agentRole, "Capital modification not permitted", { action }).catch(() => {});
      return { allowed: false, reason: "CAPITAL_MODIFICATION_NOT_PERMITTED" };
    }
  }
  await audit("POLICY", "ALLOWED", "Agent", agentRole, action, { action }).catch(() => {});
  return { allowed: true, reason: "ALLOWED" };
}
