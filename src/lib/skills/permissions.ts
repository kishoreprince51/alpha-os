/**
 * SKILLS MANAGER PERMISSIONS — enforced in code, not just in prompts (§12).
 *
 * The Skills Development & Enablement Manager may read, research, propose and
 * verify — it must never be able to reach trading, secrets, risk limits,
 * authentication or its own permission boundary. Every capability check goes
 * through assertAllowed()/assertDenied() so a call that is not explicitly
 * allowed fails closed.
 */

export const SKILLS_MANAGER_ROLE = "SKILLS_DEV_MANAGER";

export type ManagerCapability =
  // ALLOWED (prompt §12)
  | "read_code" | "read_employee_config" | "read_skill_registry"
  | "search_public_github" | "inspect_package_metadata"
  | "search_skill_directory" // SkillsDirectory free-plan API (shared 80/day ceiling, quota-controlled)
  | "run_approved_scanners" | "run_tests" | "generate_reports"
  | "create_draft_upgrade_proposal" | "create_isolated_branch"
  | "notify_ceo_or_owner"
  // NOT ALLOWED — every one of these must be denied forever (fail closed)
  | "access_broker_secrets" | "access_user_credentials" | "place_trades"
  | "enable_live_trading" | "modify_risk_limits" | "change_authentication_rules"
  | "modify_protected_ci" | "merge_own_pull_request" | "grant_self_permissions"
  | "deploy_unreviewed_code" | "execute_arbitrary_github_code"
  | "modify_kill_switch" | "submit_orders" | "bypass_api_quota";

const ALLOWED: ReadonlySet<ManagerCapability> = new Set([
  "read_code", "read_employee_config", "read_skill_registry",
  "search_public_github", "inspect_package_metadata",
  "search_skill_directory",
  "run_approved_scanners", "run_tests", "generate_reports",
  "create_draft_upgrade_proposal", "create_isolated_branch",
  "notify_ceo_or_owner",
]);

export function isAllowed(cap: ManagerCapability): boolean {
  return ALLOWED.has(cap);
}

export class PermissionDeniedError extends Error {
  constructor(public capability: ManagerCapability) {
    super(`PERMISSION_DENIED: the Skills Development Manager may never "${capability}" (enforced in code, not prompts)`);
    this.name = "PermissionDeniedError";
  }
}

/** Throws when the Skills Manager attempts a forbidden capability. */
export function assertAllowed(cap: ManagerCapability): void {
  if (!ALLOWED.has(cap)) throw new PermissionDeniedError(cap);
}

/** Convenience for the negative path: returns false instead of throwing. */
export function isDenied(cap: ManagerCapability): boolean {
  return !ALLOWED.has(cap);
}

/** Guard used by every trading-adjacent entry point: fail loudly, log nothing secret. */
export function guardNoTrading(action: string): void {
  if (["place_trades", "submit_orders", "enable_live_trading", "modify_kill_switch", "modify_risk_limits"].includes(action as ManagerCapability) || ALLOWED.has(action as ManagerCapability) === false) {
    if (!ALLOWED.has(action as ManagerCapability)) {
      throw new PermissionDeniedError(action as ManagerCapability);
    }
  }
}
