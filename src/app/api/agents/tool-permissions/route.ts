import { ownerGuard } from "@/lib/auth";
import { ok, fail, handleError, readJson } from "@/lib/api";
import {
  TOOL_REGISTRY,
  canAgentInvokeTool,
  validateToolInput,
  logToolInvocation,
  TOOL_CATEGORIES,
  PERMISSION_LEVELS,
} from "@/lib/agents/tool-permissions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    const url = new URL(req.url);
    const agentRole = url.searchParams.get("agentRole");
    const toolId = url.searchParams.get("toolId");

    if (agentRole && toolId) {
      const result = await canAgentInvokeTool(agentRole, toolId);
      return ok(result);
    }

    if (agentRole) {
      // Return all tools with permission status for this agent
      const results = await Promise.all(
        TOOL_REGISTRY.map(async (tool) => {
          const perm = await canAgentInvokeTool(agentRole, tool.id);
          return { ...tool, allowed: perm.allowed, reason: perm.reason };
        }),
      );
      return ok({ agentRole, tools: results });
    }

    return ok({
      tools: TOOL_REGISTRY,
      categories: Object.values(TOOL_CATEGORIES),
      levels: Object.values(PERMISSION_LEVELS),
    });
  } catch (e) {
    return handleError(e);
  }
}

export async function POST(req: Request) {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    const body = await readJson(req);
    const action = body.action;

    if (action === "validate") {
      const result = validateToolInput(String(body.toolId), body.input ?? {});
      return ok(result);
    }

    if (action === "log") {
      await logToolInvocation({
        agentRole: String(body.agentRole),
        toolId: String(body.toolId),
        input: body.input ?? {},
        output: body.output ?? {},
        durationMs: Number(body.durationMs ?? 0),
        error: body.error ? String(body.error) : undefined,
      });
      return ok({ logged: true });
    }

    if (action === "check") {
      const result = await canAgentInvokeTool(String(body.agentRole), String(body.toolId));
      return ok(result);
    }

    return fail("UNKNOWN_ACTION", "Supported: validate, log, check", 400);
  } catch (e) {
    return handleError(e);
  }
}