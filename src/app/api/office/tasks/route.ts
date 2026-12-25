import { ownerGuard } from "@/lib/auth";
import { ok, fail, handleError, readJson } from "@/lib/api";
import {
  createDelegatedTask,
  getTask,
  listTasks,
  updateTaskStatus,
  assignTaskToAgent,
  completeTaskWithDeliverable,
  classifyInstruction,
  TASK_STATES,
  TASK_PRIORITY,
} from "@/lib/office/task-delegation";
import type { TaskState } from "@/lib/office/task-delegation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    const url = new URL(req.url);
    const id = url.searchParams.get("id");
    if (id) {
      const task = await getTask(id);
      if (!task) return fail("TASK_NOT_FOUND", "", 404);
      return ok(task);
    }
    const agentRole = url.searchParams.get("agentRole") ?? undefined;
    const department = url.searchParams.get("department") ?? undefined;
    const status = url.searchParams.get("status") ?? undefined;
    const limit = parseInt(url.searchParams.get("limit") ?? "50", 10);
    const offset = parseInt(url.searchParams.get("offset") ?? "0", 10);
    const tasks = await listTasks({ agentRole, department, status: status as any, limit, offset });
    return ok({ tasks, count: tasks.length });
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

    if (action === "classify") {
      const result = await classifyInstruction(String(body.instruction ?? ""));
      return ok(result);
    }

    if (action === "create") {
      const task = await createDelegatedTask({
        objective: String(body.objective ?? ""),
        description: String(body.description ?? ""),
        priority: body.priority ? Number(body.priority) : undefined,
        department: String(body.department ?? "MARKET_INTEL"),
        assignedAgent: String(body.assignedAgent ?? "MARKET_ANALYST"),
        parentTaskId: body.parentTaskId ? String(body.parentTaskId) : undefined,
        dependencies: Array.isArray(body.dependencies) ? body.dependencies : undefined,
        expectedDeliverable: String(body.expectedDeliverable ?? "Research report"),
        deadline: body.deadline ? new Date(body.deadline) : undefined,
        createdBy: body.createdBy ? String(body.createdBy) : "OWNER",
      });
      return ok(task);
    }

    if (action === "update_status") {
      const result = await updateTaskStatus(String(body.id), String(body.status) as TaskState, body.reason ? String(body.reason) : undefined);
      if (!result.updated) return fail("INVALID_TRANSITION", result.error ?? "", 400);
      return ok(result.task);
    }

    if (action === "assign") {
      const result = await assignTaskToAgent(String(body.taskId), String(body.agentRole), String(body.reason ?? "Capability match"));
      if (!result.assigned) return fail("ASSIGN_FAILED", result.error ?? "", 400);
      return ok(result);
    }

    if (action === "complete") {
      const result = await completeTaskWithDeliverable(
        String(body.taskId),
        String(body.deliverableRef ?? ""),
        Array.isArray(body.evidenceRefs) ? body.evidenceRefs : [],
        body.status === "FAILED" ? "FAILED" : "COMPLETED",
        body.failureReason ? String(body.failureReason) : undefined,
      );
      if (!result.completed) return fail("COMPLETE_FAILED", result.error ?? "", 400);
      return ok(result);
    }

    return fail("UNKNOWN_ACTION", "Supported: classify, create, update_status, assign, complete", 400);
  } catch (e) {
    return handleError(e);
  }
}