/** Tool Permission Framework — Phase 4.
 * Defines all available tools with categories, permission levels, and
 * per-agent access controls. Integrates with existing AgentPermission model.
 */
import "server-only";
import { db } from "@/lib/db";

export const TOOL_CATEGORIES = {
  RESEARCH: "research",
  ANALYSIS: "analysis",
  CALCULATION: "calculation",
  REPORTING: "reporting",
  TASK_CREATION: "task_creation",
  PIPELINE_EXECUTION: "pipeline_execution",
  TELEGRAM: "telegram",
  MODEL_ACCESS: "model_access",
  FINANCIAL: "financial",
  TRADE_EXECUTION: "trade_execution",
  RISK_GATE: "risk_gate",
  CAPITAL_CONFIG: "capital_config",
  DATABASE_WRITE: "database_write",
  SECRET_ACCESS: "secret_access",
} as const;

export type ToolCategory = (typeof TOOL_CATEGORIES)[keyof typeof TOOL_CATEGORIES];

export const PERMISSION_LEVELS = {
  READ: "read",
  WRITE: "write",
  EXECUTE: "execute",
  HIGH_IMPACT: "high_impact",
} as const;

export type PermissionLevel = (typeof PERMISSION_LEVELS)[keyof typeof PERMISSION_LEVELS];

export interface ToolDefinition {
  id: string;
  name: string;
  category: ToolCategory;
  purpose: string;
  inputSchema: any;
  outputSchema: any;
  permissionLevel: PermissionLevel;
  timeoutSeconds: number;
  resourceLimit: string;
  auditRequired: boolean;
  errorBehavior: string;
}

// ---- Tool Registry ----
export const TOOL_REGISTRY: ToolDefinition[] = [
  // Research tools
  {
    id: "market_data_retrieve",
    name: "Market Data Retrieve",
    category: "research",
    purpose: "Retrieve market data for analysis",
    inputSchema: { symbol: "string", timeframe: "string" },
    outputSchema: { bars: "array", metadata: "object" },
    permissionLevel: "read",
    timeoutSeconds: 30,
    resourceLimit: "500 bars max",
    auditRequired: false,
    errorBehavior: "return null, log error",
  },
  {
    id: "financial_analysis",
    name: "Financial Analysis",
    category: "analysis",
    purpose: "Perform financial calculations",
    inputSchema: { symbol: "string", metric: "string" },
    outputSchema: { result: "number", details: "object" },
    permissionLevel: "read",
    timeoutSeconds: 60,
    resourceLimit: "100 calculations max",
    auditRequired: false,
    errorBehavior: "return null, log error",
  },
  {
    id: "historical_calculation",
    name: "Historical Calculation",
    category: "calculation",
    purpose: "Run historical backtests and calculations",
    inputSchema: { strategy: "string", period: "string" },
    outputSchema: { results: "array", metrics: "object" },
    permissionLevel: "execute",
    timeoutSeconds: 300,
    resourceLimit: "1 backtest per request",
    auditRequired: true,
    errorBehavior: "return error, log",
  },
  {
    id: "document_search",
    name: "Document Search",
    category: "research",
    purpose: "Search stored documents and knowledge base",
    inputSchema: { query: "string", limit: "number" },
    outputSchema: { documents: "array" },
    permissionLevel: "read",
    timeoutSeconds: 15,
    resourceLimit: "10 results max",
    auditRequired: false,
    errorBehavior: "return empty, log error",
  },
  {
    id: "report_generation",
    name: "Report Generation",
    category: "reporting",
    purpose: "Generate research reports",
    inputSchema: { type: "string", params: "object" },
    outputSchema: { report: "object" },
    permissionLevel: "write",
    timeoutSeconds: 120,
    resourceLimit: "1 report per request",
    auditRequired: true,
    errorBehavior: "return error, log",
  },
  // Operational tools
  {
    id: "task_creation",
    name: "Task Creation",
    category: "task_creation",
    purpose: "Create new tasks in the system",
    inputSchema: { objective: "string", department: "string" },
    outputSchema: { taskId: "string" },
    permissionLevel: "write",
    timeoutSeconds: 10,
    resourceLimit: "10 tasks per minute",
    auditRequired: true,
    errorBehavior: "return error, log",
  },
  {
    id: "pipeline_execution",
    name: "Pipeline Execution",
    category: "pipeline_execution",
    purpose: "Execute research pipelines",
    inputSchema: { pipelineType: "string", params: "object" },
    outputSchema: { runId: "string", status: "string" },
    permissionLevel: "execute",
    timeoutSeconds: 600,
    resourceLimit: "1 pipeline per request",
    auditRequired: true,
    errorBehavior: "return error, log",
  },
  {
    id: "telegram_notification",
    name: "Telegram Notification",
    category: "telegram",
    purpose: "Send Telegram notifications to owner",
    inputSchema: { message: "string", priority: "string" },
    outputSchema: { sent: "boolean", messageId: "string" },
    permissionLevel: "write",
    timeoutSeconds: 30,
    resourceLimit: "5 messages per minute",
    auditRequired: true,
    errorBehavior: "return error, log",
  },
  {
    id: "model_access",
    name: "Model Access",
    category: "model_access",
    purpose: "Access local LLM for inference",
    inputSchema: { prompt: "string", model: "string" },
    outputSchema: { response: "string", tokens: "number" },
    permissionLevel: "execute",
    timeoutSeconds: 120,
    resourceLimit: "1 inference per request",
    auditRequired: false,
    errorBehavior: "return null, log error",
  },
  // Restricted tools
  {
    id: "financial_account_change",
    name: "Financial Account Change",
    category: "financial",
    purpose: "Modify financial account state",
    inputSchema: { accountId: "string", changes: "object" },
    outputSchema: { success: "boolean" },
    permissionLevel: "high_impact",
    timeoutSeconds: 30,
    resourceLimit: "1 per request",
    auditRequired: true,
    errorBehavior: "return error, log, alert owner",
  },
  {
    id: "trade_approval",
    name: "Trade Approval",
    category: "trade_execution",
    purpose: "Approve a trade for execution",
    inputSchema: { recommendationId: "string", approved: "boolean" },
    outputSchema: { approved: "boolean" },
    permissionLevel: "high_impact",
    timeoutSeconds: 30,
    resourceLimit: "1 per request",
    auditRequired: true,
    errorBehavior: "return error, log, alert owner",
  },
  {
    id: "order_cancellation",
    name: "Order Cancellation",
    category: "trade_execution",
    purpose: "Cancel pending orders",
    inputSchema: { orderId: "string", reason: "string" },
    outputSchema: { cancelled: "boolean" },
    permissionLevel: "high_impact",
    timeoutSeconds: 30,
    resourceLimit: "1 per request",
    auditRequired: true,
    errorBehavior: "return error, log, alert owner",
  },
  {
    id: "trading_authorization",
    name: "Trading Authorization",
    category: "trade_execution",
    purpose: "Authorize live trading (disabled by default)",
    inputSchema: { authorized: "boolean" },
    outputSchema: { authorized: "boolean" },
    permissionLevel: "high_impact",
    timeoutSeconds: 30,
    resourceLimit: "1 per request",
    auditRequired: true,
    errorBehavior: "return error, log, alert owner",
  },
  {
    id: "risk_gateway_check",
    name: "Risk Gateway Check",
    category: "risk_gate",
    purpose: "Evaluate trade against risk gateway",
    inputSchema: { proposal: "object" },
    outputSchema: { verdict: "string", checks: "array" },
    permissionLevel: "execute",
    timeoutSeconds: 30,
    resourceLimit: "1 per request",
    auditRequired: true,
    errorBehavior: "return error, log",
  },
  {
    id: "capital_config_change",
    name: "Capital Config Change",
    category: "capital_config",
    purpose: "Modify capital configuration",
    inputSchema: { changes: "object" },
    outputSchema: { success: "boolean" },
    permissionLevel: "high_impact",
    timeoutSeconds: 30,
    resourceLimit: "1 per request",
    auditRequired: true,
    errorBehavior: "return error, log, alert owner",
  },
  {
    id: "database_write",
    name: "Database Write",
    category: "database_write",
    purpose: "Direct database write (restricted)",
    inputSchema: { table: "string", data: "object" },
    outputSchema: { success: "boolean" },
    permissionLevel: "high_impact",
    timeoutSeconds: 30,
    resourceLimit: "1 per request",
    auditRequired: true,
    errorBehavior: "return error, log, alert owner",
  },
  {
    id: "secret_access",
    name: "Secret Access",
    category: "secret_access",
    purpose: "Access secrets or credentials (always denied)",
    inputSchema: { secretName: "string" },
    outputSchema: { value: "string" },
    permissionLevel: "high_impact",
    timeoutSeconds: 0,
    resourceLimit: "0 per request",
    auditRequired: true,
    errorBehavior: "deny, log, alert owner",
  },
];

/** Validate tool input against schema. */
export function validateToolInput(toolId: string, input: any): { valid: boolean; errors: string[] } {
  const tool = TOOL_REGISTRY.find((t) => t.id === toolId);
  if (!tool) return { valid: false, errors: ["TOOL_NOT_FOUND"] };

  const errors: string[] = [];
  const schema = tool.inputSchema;

  for (const key of Object.keys(schema)) {
    if (!(key in input)) {
      errors.push(`MISSING_REQUIRED_FIELD: ${key}`);
    }
  }

  return { valid: errors.length === 0, errors };
}

/** Resolve whether a permission level is granted from either stored shape:
 *  - legacy/enhanced arrays:          { research: ["read", "write"] }
 *  - object booleans:                 { research: { read: true } }
 *  "deny" always wins; execute/write imply read. */
export function isToolLevelGranted(categoryPerms: any, level: string): boolean {
  if (!categoryPerms) return false;
  if (Array.isArray(categoryPerms)) {
    if (categoryPerms.includes("deny")) return false;
    if (categoryPerms.includes(level)) return true;
    if (level === "read" && (categoryPerms.includes("execute") || categoryPerms.includes("write"))) return true;
    return false;
  }
  if (typeof categoryPerms === "object") {
    if (categoryPerms.deny === true) return false;
    if (categoryPerms[level] === true) return true;
    if (level === "read" && (categoryPerms.execute === true || categoryPerms.write === true)) return true;
    return false;
  }
  return false;
}

/** Check if an agent can invoke a tool. */
export async function canAgentInvokeTool(
  agentRole: string,
  toolId: string,
): Promise<{ allowed: boolean; reason?: string }> {
  const tool = TOOL_REGISTRY.find((t) => t.id === toolId);
  if (!tool) return { allowed: false, reason: "TOOL_NOT_FOUND" };

  // Secret access is ALWAYS denied to every agent, regardless of grants.
  if (tool.category === "secret_access") {
    return { allowed: false, reason: "secret_access is always denied" };
  }

  const agent = await db.agentRegistry.findUnique({ where: { role: agentRole } });
  if (!agent) return { allowed: false, reason: "AGENT_NOT_FOUND" };

  let perms: any = {};
  try {
    perms = agent.permissions ? JSON.parse(agent.permissions as string) : {};
  } catch {
    perms = {};
  }
  const categoryPerms = perms?.[tool.category];

  if (!isToolLevelGranted(categoryPerms, tool.permissionLevel)) {
    return {
      allowed: false,
      reason: `Agent ${agentRole} lacks ${tool.permissionLevel} permission on ${tool.category}`,
    };
  }

  // Restricted tools require explicit approval
  if (tool.category === "trade_execution" || tool.category === "financial") {
    const perm = await db.agentPermission.findUnique({
      where: { agentRole_permission: { agentRole, permission: tool.id } },
    });
    if (!perm || !perm.granted) {
      return {
        allowed: false,
        reason: `Restricted tool ${toolId} requires explicit permission grant`,
      };
    }
  }

  return { allowed: true };
}

/** Log tool invocation for audit. */
export async function logToolInvocation(params: {
  agentRole: string;
  toolId: string;
  input: any;
  output: any;
  durationMs: number;
  error?: string;
}) {
  await db.auditLog.create({
    data: {
      actor: params.agentRole,
      action: "TOOL_INVOCATION",
      entity: "Tool",
      entityId: params.toolId,
      summary: `${params.agentRole} invoked ${params.toolId}${params.error ? ` — ERROR: ${params.error}` : ""}`,
      detailsJson: JSON.stringify({
        input: JSON.stringify(params.input).slice(0, 1000),
        output: JSON.stringify(params.output).slice(0, 1000),
        durationMs: params.durationMs,
        error: params.error,
      }),
    },
  });
}

export default {
  TOOL_REGISTRY,
  TOOL_CATEGORIES,
  PERMISSION_LEVELS,
  validateToolInput,
  canAgentInvokeTool,
  logToolInvocation,
};