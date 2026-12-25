/** CEO Task Delegation Engine — Phase 4.
 * Transforms owner instructions into structured tasks with lifecycle management.
 * Integrates with existing office assignments and workflow engine.
 */
import "server-only";
import { db } from "@/lib/db";

export const TASK_STATES = {
  INBOX: "INBOX",
  PLANNING: "PLANNING",
  ASSIGNED: "ASSIGNED",
  QUEUED: "QUEUED",
  RUNNING: "RUNNING",
  REVIEW: "REVIEW",
  COMPLETED: "COMPLETED",
  FAILED: "FAILED",
  BLOCKED: "BLOCKED",
  CANCELLED: "CANCELLED",
  REJECTED: "REJECTED",
} as const;

export type TaskState = (typeof TASK_STATES)[keyof typeof TASK_STATES];

export const TASK_PRIORITY = {
  CRITICAL: 1,
  HIGH: 2,
  MEDIUM: 3,
  LOW: 4,
  BACKLOG: 5,
} as const;

export interface DelegatedTask {
  id: string;
  parentTaskId?: string;
  objective: string;
  description: string;
  priority: number;
  department: string;
  assignedAgent: string;
  dependencies: string[];
  expectedDeliverable: string;
  deadline?: Date;
  status: TaskState;
  retryCount: number;
  createdAt: Date;
  startedAt?: Date;
  completedAt?: Date;
  resultRef?: string;
  evidenceRefs: string[];
  failureReason?: string;
  createdBy: string;
}

/** Classify an owner instruction into a task type. */
export async function classifyInstruction(instruction: string): Promise<{
  type: "CONVERSATIONAL" | "RESEARCH" | "TASK_CREATION" | "OPERATIONAL" | "RESTRICTED";
  confidence: number;
  reasoning: string;
}> {
  const q = instruction.toLowerCase();
  const researchKeywords = ["research", "analyze", "study", "investigate", "compare", "evaluate", "backtest", "validate"];
  const operationalKeywords = ["pause", "resume", "cancel", "show", "list", "status", "report", "generate"];
  const restrictedKeywords = ["trade", "execute", "buy", "sell", "cancel order", "approve", "live"];

  if (restrictedKeywords.some((k) => q.includes(k))) {
    return { type: "RESTRICTED", confidence: 0.8, reasoning: "Instruction contains trading/execution keywords" };
  }
  if (researchKeywords.some((k) => q.includes(k))) {
    return { type: "RESEARCH", confidence: 0.9, reasoning: "Instruction contains research keywords" };
  }
  if (operationalKeywords.some((k) => q.includes(k))) {
    return { type: "OPERATIONAL", confidence: 0.8, reasoning: "Instruction contains operational keywords" };
  }
  return { type: "CONVERSATIONAL", confidence: 0.6, reasoning: "Default classification" };
}

/** Create a new delegated task. */
export async function createDelegatedTask(params: {
  objective: string;
  description: string;
  priority?: number;
  department: string;
  assignedAgent: string;
  parentTaskId?: string;
  dependencies?: string[];
  expectedDeliverable: string;
  deadline?: Date;
  createdBy?: string;
}): Promise<DelegatedTask> {
  const task = await db.agentTaskLog.create({
    data: {
      agentRole: params.assignedAgent,
      taskType: params.objective,
      status: TASK_STATES.INBOX,
      details: JSON.stringify({
        objective: params.objective,
        description: params.description,
        priority: params.priority ?? TASK_PRIORITY.MEDIUM,
        department: params.department,
        parentTaskId: params.parentTaskId,
        dependencies: params.dependencies ?? [],
        expectedDeliverable: params.expectedDeliverable,
        deadline: params.deadline?.toISOString(),
        createdBy: params.createdBy ?? "OWNER",
      }),
      startedAt: new Date(),
    },
  });

  return {
    id: task.id,
    parentTaskId: params.parentTaskId,
    objective: params.objective,
    description: params.description,
    priority: params.priority ?? TASK_PRIORITY.MEDIUM,
    department: params.department,
    assignedAgent: params.assignedAgent,
    dependencies: params.dependencies ?? [],
    expectedDeliverable: params.expectedDeliverable,
    deadline: params.deadline,
    status: TASK_STATES.INBOX,
    retryCount: 0,
    createdAt: task.startedAt,
    evidenceRefs: [],
    createdBy: params.createdBy ?? "OWNER",
  };
}

/** Get task by ID. */
export async function getTask(id: string): Promise<DelegatedTask | null> {
  const task = await db.agentTaskLog.findUnique({ where: { id } });
  if (!task) return null;
  const meta = parseTaskMeta(task.details);
  return {
    id: task.id,
    parentTaskId: meta.parentTaskId,
    objective: meta.objective ?? task.taskType,
    description: meta.description ?? "",
    priority: meta.priority ?? TASK_PRIORITY.MEDIUM,
    department: meta.department ?? "UNKNOWN",
    assignedAgent: task.agentRole,
    dependencies: meta.dependencies ?? [],
    expectedDeliverable: meta.expectedDeliverable ?? "",
    deadline: meta.deadline ? new Date(meta.deadline) : undefined,
    status: task.status as TaskState,
    retryCount: meta.retryCount ?? 0,
    createdAt: task.startedAt,
    startedAt: task.startedAt,
    completedAt: task.completedAt ?? undefined,
    resultRef: meta.resultRef,
    evidenceRefs: meta.evidenceRefs ?? [],
    failureReason: meta.failureReason,
    createdBy: meta.createdBy ?? "SYSTEM",
  };
}

/** List tasks with filters. */
export async function listTasks(params: {
  agentRole?: string;
  department?: string;
  status?: TaskState;
  limit?: number;
  offset?: number;
}): Promise<DelegatedTask[]> {
  const where: any = {};
  if (params.agentRole) where.agentRole = params.agentRole;
  const tasks = await db.agentTaskLog.findMany({
    where,
    orderBy: { startedAt: "desc" },
    take: params.limit ?? 50,
    skip: params.offset ?? 0,
  });
  const result: DelegatedTask[] = [];
  for (const t of tasks) {
    const meta = parseTaskMeta(t.details);
    if (params.department && meta.department !== params.department) continue;
    if (params.status && t.status !== params.status) continue;
    result.push({
      id: t.id,
      parentTaskId: meta.parentTaskId,
      objective: meta.objective ?? t.taskType,
      description: meta.description ?? "",
      priority: meta.priority ?? TASK_PRIORITY.MEDIUM,
      department: meta.department ?? "UNKNOWN",
      assignedAgent: t.agentRole,
      dependencies: meta.dependencies ?? [],
      expectedDeliverable: meta.expectedDeliverable ?? "",
      deadline: meta.deadline ? new Date(meta.deadline) : undefined,
      status: t.status as TaskState,
      retryCount: meta.retryCount ?? 0,
      createdAt: t.startedAt,
      startedAt: t.startedAt,
      completedAt: t.completedAt ?? undefined,
      resultRef: meta.resultRef,
      evidenceRefs: meta.evidenceRefs ?? [],
      failureReason: meta.failureReason,
      createdBy: meta.createdBy ?? "SYSTEM",
    });
  }
  return result;
}

/** Update task status with transition validation. */
export async function updateTaskStatus(
  id: string,
  newStatus: TaskState,
  reason?: string,
): Promise<{ updated: boolean; task?: DelegatedTask; error?: string }> {
  const task = await db.agentTaskLog.findUnique({ where: { id } });
  if (!task) return { updated: false, error: "TASK_NOT_FOUND" };

  const validTransitions: Record<string, string[]> = {
    INBOX: ["PLANNING", "CANCELLED"],
    PLANNING: ["ASSIGNED", "CANCELLED", "BLOCKED"],
    ASSIGNED: ["QUEUED", "CANCELLED", "BLOCKED"],
    QUEUED: ["RUNNING", "CANCELLED", "BLOCKED"],
    RUNNING: ["REVIEW", "COMPLETED", "FAILED", "CANCELLED"],
    REVIEW: ["COMPLETED", "REJECTED", "FAILED", "BLOCKED"],
  };

  if (!validTransitions[task.status]?.includes(newStatus)) {
    return {
      updated: false,
      error: `INVALID_TRANSITION: ${task.status} → ${newStatus} is not allowed`,
    };
  }

  const updated = await db.agentTaskLog.update({
    where: { id },
    data: {
      status: newStatus,
      ...(newStatus === "COMPLETED" || newStatus === "FAILED" ? { completedAt: new Date() } : {}),
      details: JSON.stringify({
        ...parseTaskMeta(task.details),
        ...(reason ? { failureReason: reason } : {}),
      }),
    },
  });

  const updatedTask = await getTask(id);
  return { updated: true, task: updatedTask ?? undefined };
}

/** Assign task to agent based on capability. */
export async function assignTaskToAgent(
  taskId: string,
  agentRole: string,
  reason: string,
): Promise<{ assigned: boolean; error?: string }> {
  const task = await db.agentTaskLog.findUnique({ where: { id: taskId } });
  if (!task) return { assigned: false, error: "TASK_NOT_FOUND" };

  const agent = await db.agentRegistry.findUnique({ where: { role: agentRole } });
  if (!agent) return { assigned: false, error: "AGENT_NOT_FOUND" };

  await db.agentTaskLog.update({
    where: { id: taskId },
    data: {
      agentRole,
      status: TASK_STATES.ASSIGNED,
      details: JSON.stringify({
        ...parseTaskMeta(task.details),
        assignedReason: reason,
      }),
    },
  });

  return { assigned: true };
}

/** Record task completion with deliverable and evidence. */
export async function completeTaskWithDeliverable(
  taskId: string,
  deliverableRef: string,
  evidenceRefs: string[],
  status: "COMPLETED" | "FAILED" = "COMPLETED",
  failureReason?: string,
): Promise<{ completed: boolean; error?: string }> {
  const task = await db.agentTaskLog.findUnique({ where: { id: taskId } });
  if (!task) return { completed: false, error: "TASK_NOT_FOUND" };

  await db.agentTaskLog.update({
    where: { id: taskId },
    data: {
      status,
      completedAt: new Date(),
      details: JSON.stringify({
        ...parseTaskMeta(task.details),
        resultRef: deliverableRef,
        evidenceRefs,
        ...(failureReason ? { failureReason } : {}),
      }),
    },
  });

  return { completed: true };
}

/** Detect circular dependencies in task graph. */
export async function detectCircularDependencies(
  tasks: { id: string; dependencies: string[] }[],
): Promise<{ hasCycle: boolean; cycle?: string[] }> {
  const taskMap = new Map(tasks.map((t) => [t.id, t]));
  const visited = new Set<string>();
  const recursionStack = new Set<string>();

  function dfs(taskId: string, path: string[]): string[] | null {
    if (recursionStack.has(taskId)) {
      return path.slice(path.indexOf(taskId));
    }
    if (visited.has(taskId)) return null;

    visited.add(taskId);
    recursionStack.add(taskId);

    const task = taskMap.get(taskId);
    if (task) {
      for (const dep of task.dependencies) {
        const cycle = dfs(dep, [...path, taskId]);
        if (cycle) return cycle;
      }
    }

    recursionStack.delete(taskId);
    return null;
  }

  for (const task of tasks) {
    const cycle = dfs(task.id, []);
    if (cycle) {
      return { hasCycle: true, cycle };
    }
  }
  return { hasCycle: false };
}

function parseTaskMeta(details: string): any {
  try {
    return JSON.parse(details);
  } catch {
    return {};
  }
}

export default {
  classifyInstruction,
  createDelegatedTask,
  getTask,
  listTasks,
  updateTaskStatus,
  assignTaskToAgent,
  completeTaskWithDeliverable,
  detectCircularDependencies,
  TASK_STATES,
  TASK_PRIORITY,
};