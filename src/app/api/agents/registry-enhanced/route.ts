import { ownerGuard } from "@/lib/auth";
import { ok, fail, handleError, readJson } from "@/lib/api";
import {
  seedEnhancedAgents,
  getAgentWithHierarchy,
  transitionAgentLifecycle,
  checkAgentToolPermission,
  AGENT_LIFECYCLE,
  DEPARTMENT_HIERARCHY,
} from "@/lib/agents/registry-enhanced";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    const url = new URL(req.url);
    const role = url.searchParams.get("role");

    if (url.searchParams.get("seed") === "1") {
      await seedEnhancedAgents();
      return ok({ seeded: true });
    }

    if (role) {
      const agent = await getAgentWithHierarchy(role);
      if (!agent) return fail("AGENT_NOT_FOUND", "", 404);
      return ok(agent);
    }

    // List all enhanced agents
    const { db } = await import("@/lib/db");
    const agents = await db.agentRegistry.findMany({ orderBy: { role: "asc" } });
    const enhanced = await Promise.all(
      agents.map(async (a) => {
        const hierarchy = DEPARTMENT_HIERARCHY[a.department as keyof typeof DEPARTMENT_HIERARCHY];
        return {
          ...a,
          hierarchy,
          lifecycle: a.status,
          permissions: a.permissions ? JSON.parse(a.permissions as string) : {},
          capabilities: a.capabilities ? JSON.parse(a.capabilities as string) : [],
        };
      }),
    );
    return ok({ agents: enhanced, count: enhanced.length });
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

    if (action === "seed") {
      await seedEnhancedAgents();
      return ok({ seeded: true });
    }

    if (action === "transition") {
      const result = await transitionAgentLifecycle(
        String(body.agentRole),
        String(body.from) as any,
        String(body.to) as any,
        body.reason ? String(body.reason) : undefined,
        body.actor ? String(body.actor) : "OWNER",
      );
      return ok(result);
    }

    if (action === "check_permission") {
      const result = await checkAgentToolPermission(
        String(body.agentRole),
        String(body.category) as any,
        String(body.level) as any,
      );
      return ok(result);
    }

    return fail("UNKNOWN_ACTION", "Supported: seed, transition, check_permission", 400);
  } catch (e) {
    return handleError(e);
  }
}