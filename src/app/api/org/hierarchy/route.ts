import { ownerGuard } from "@/lib/auth";
import { ok, handleError } from "@/lib/api";
import { ORG_NODES, getHierarchyTree, validateHierarchy, canDelegate } from "@/lib/org/hierarchy";
export const runtime = "nodejs";

export async function GET() {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    return ok({
      tree: getHierarchyTree(),
      nodes: ORG_NODES.map((n) => ({
        id: n.id, name: n.name, title: n.title, parent: n.parent, department: n.department, kind: n.kind,
        responsibilities: n.responsibilities, allowedTools: n.allowedTools, rosterRoles: n.rosterRoles,
        deptKeys: n.deptKeys, existingModules: n.existingModules,
        canOverrideRisk: n.canOverrideRisk, canChangeTradingBudget: n.canChangeTradingBudget,
        canPlacePaperOrders: n.canPlacePaperOrders, canPlaceLiveOrders: n.canPlaceLiveOrders,
        inputSchema: n.inputSchema, outputSchema: n.outputSchema,
      })),
      validation: validateHierarchy(),
      rules: {
        bossDelegatesToAll: canDelegate("BOSS", "CHIEF_TRADING_AGENT") && canDelegate("BOSS", "RISK_MANAGEMENT_AGENT"),
        chiefCannotDelegateToRisk: !canDelegate("CHIEF_TRADING_AGENT", "RISK_MANAGEMENT_AGENT"),
        riskIndependent: true,
        liveTradingDefault: "DISABLED",
      },
    });
  } catch (e) {
    return handleError(e);
  }
}
