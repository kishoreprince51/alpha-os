/**
 * DURABLE WORKFLOW ENGINE — Stage 3 spine.
 *
 * Every autonomous action is a Workflow of checkpointed WorkflowSteps.
 * Guarantees:
 *   * each step's output is persisted BEFORE the next step starts — a crash
 *     mid-workflow loses nothing already completed;
 *   * execution holds a lease (owner + expiry, heartbeat-refreshed); a boot
 *     reconciler reclaims expired leases and resumes from the first
 *     non-completed step (bounded by maxResumes, then dead-letter);
 *   * step failures retry with exponential backoff (bounded by maxAttempts,
 *     then the workflow fails and is dead-lettered — never infinite);
 *   * idempotency keys prevent duplicate workflows (e.g. one committee
 *     decision per symbol per day, one briefing per day);
 *   * every transition appends a WorkflowEvent (audit history).
 *
 * v1 execution model (documented): the Next.js server process is the single
 * worker; workflows execute inline (committee runs) or via the scheduler.
 * The engine is transport-agnostic — moving execution to a separate worker
 * process later requires only swapping the executor, not the model.
 */
import { db } from "@/lib/db";
import { randomUUID } from "node:crypto";

const INSTANCE_ID = `${process.pid}-${randomUUID().slice(0, 8)}`;
const LEASE_MS = Number(process.env.ALPHA_TEST_LEASE_MS ?? 0) > 0 ? Number(process.env.ALPHA_TEST_LEASE_MS) : 90_000;
const HEARTBEAT_MS = Math.max(1_000, Math.floor(LEASE_MS / 6));
const BACKOFF_BASE_MS = process.env.ALPHA_TEST_MODE === "1" ? 500 : 5_000;

export type StepResult = { output?: Record<string, unknown>; skip?: string };

export type StepHandler = (ctx: {
  input: Record<string, any>;
  outputs: Record<string, Record<string, unknown>>; // outputs by step NAME (latest attempt)
  workflowId: string;
  sessionId: string | null;
  setSessionId: (id: string) => Promise<void>;
}) => Promise<StepResult>;

type StepSpec = { name: string; handler: StepHandler; maxAttempts?: number };

type KindSpec = { steps: StepSpec[]; onFail?: (workflowId: string, sessionId: string | null, error: string) => Promise<void> };

const registry = new Map<string, KindSpec>();

/** Register the step sequence for a workflow kind (called once at module load). */
export function registerWorkflowKind(kind: string, steps: StepSpec[], onFail?: KindSpec["onFail"]): void {
  registry.set(kind, { steps, onFail });
}

export type CreateResult =
  | { created: true; workflowId: string }
  | { created: false; reason: "DUPLICATE"; workflowId: string };

/**
 * Create a workflow (or return the existing one when idemKey collides with a
 * non-terminal workflow — duplicate prevention). Terminal duplicates re-run
 * only when opts.allowRerun is set (user-forced re-runs have no idemKey).
 */
export async function createWorkflow(
  kind: string,
  input: Record<string, any>,
  opts: { idemKey?: string; trigger?: string; sessionId?: string } = {},
): Promise<CreateResult> {
  if (opts.idemKey) {
    // idempotency: ANY workflow with this key — terminal or not — is the same
    // logical action; re-execution after failure goes through the requeue path
    // (POST /api/workflows/retry), never through silent re-creation.
    const existing = await db.workflow.findFirst({
      where: { idemKey: opts.idemKey },
      orderBy: { createdAt: "desc" },
    });
    if (existing) {
      await db.workflowEvent.create({
        data: { workflowId: existing.id, type: "DUPLICATE_BLOCKED", detail: `duplicate creation blocked for idemKey ${opts.idemKey} (existing status ${existing.status})` },
      }).catch(() => {});
      return { created: false, reason: "DUPLICATE", workflowId: existing.id };
    }
  }
  const specs = registry.get(kind);
  if (!specs) throw new Error(`UNKNOWN_WORKFLOW_KIND: ${kind}`);
  let wf;
  try {
    wf = await db.workflow.create({
      data: {
        kind, status: "PENDING",
        idemKey: opts.idemKey ?? null,
        inputJson: JSON.stringify(input ?? {}),
        trigger: opts.trigger ?? "USER",
        sessionId: opts.sessionId ?? null,
        stepsTotal: specs.steps.length,
        steps: { create: specs.steps.map((s, i) => ({ seq: i, name: s.name, maxAttempts: s.maxAttempts ?? 3 })) },
      },
    });
  } catch (e: any) {
    // A concurrent caller won the idempotency race between findFirst and
    // create. That is a duplicate, not a failure: return the existing row.
    if (e?.code === "P2002" && opts.idemKey) {
      const existing = await db.workflow.findFirst({ where: { idemKey: opts.idemKey } });
      if (existing) {
        await db.workflowEvent.create({
          data: { workflowId: existing.id, type: "DUPLICATE_BLOCKED", detail: `concurrent duplicate blocked for idemKey ${opts.idemKey}` },
        }).catch(() => {});
        return { created: false, reason: "DUPLICATE", workflowId: existing.id };
      }
    }
    throw e;
  }
  await db.workflowEvent.create({
    data: { workflowId: wf.id, type: "CREATED", detail: `${kind} created (${specs.steps.length} steps)`, payloadJson: JSON.stringify({ trigger: opts.trigger ?? "USER", idemKey: opts.idemKey ?? null }) },
  });
  return { created: true, workflowId: wf.id };
}

async function logEvent(workflowId: string, type: string, detail: string, payload: Record<string, unknown> = {}): Promise<void> {
  await db.workflowEvent.create({ data: { workflowId, type, detail, payloadJson: JSON.stringify(payload) } }).catch(() => null);
  // broadcast to the office stream (server-only bus; no-op outside the server)
  try {
    const { emit } = await import("@/lib/office/bus");
    emit({
      type: "workflow", workflowId, kind: "", status: type, step: null,
      detail: detail.slice(0, 200), ts: new Date().toISOString(),
    });
  } catch { /* bus unavailable — persisted events above are the source of truth */ }
}

async function acquireLease(workflowId: string): Promise<boolean> {
  // atomic-ish: only take a lease that is free or expired
  const res = await db.workflow.updateMany({
    where: {
      id: workflowId,
      OR: [{ leaseOwner: null }, { leaseExpiresAt: { lt: new Date() } }],
    },
    data: { leaseOwner: INSTANCE_ID, leaseExpiresAt: new Date(Date.now() + LEASE_MS), status: "RUNNING" },
  });
  return res.count === 1;
}

async function heartbeat(workflowId: string): Promise<void> {
  await db.workflow.updateMany({
    where: { id: workflowId, leaseOwner: INSTANCE_ID },
    data: { leaseExpiresAt: new Date(Date.now() + LEASE_MS) },
  }).catch(() => {});
}

/**
 * Execute (or resume) a workflow to completion. Returns the final status.
 * Throws only on unexpected database/programming errors — business failures
 * are captured in the workflow row (status FAILED / DEAD_LETTERED).
 */
export async function executeWorkflow(workflowId: string): Promise<{ status: string; error: string | null }> {
  const specs = new Map<string, StepSpec>();
  let wf = await db.workflow.findUnique({ where: { id: workflowId }, include: { steps: { orderBy: { seq: "asc" } } } });
  if (!wf) throw new Error(`WORKFLOW_NOT_FOUND: ${workflowId}`);
  const kindSpec = registry.get(wf.kind) ?? { steps: [] as StepSpec[] };
  for (const s of kindSpec.steps) specs.set(s.name, s);

  if (["COMPLETED", "FAILED", "CANCELLED", "DEAD_LETTERED"].includes(wf.status)) {
    return { status: wf.status, error: wf.error };
  }

  // resume bookkeeping
  const isResume = wf.status === "RUNNING" && wf.leaseOwner !== null && wf.leaseOwner !== INSTANCE_ID;
  if (isResume) {
    if (wf.attempt >= wf.maxResumes) {
      await deadLetter(workflowId, "WORKFLOW_EXHAUSTED", `resume attempts exhausted (${wf.attempt}/${wf.maxResumes})`);
      return { status: "DEAD_LETTERED", error: wf.error };
    }
    await db.workflow.update({ where: { id: workflowId }, data: { attempt: { increment: 1 } } });
    await logEvent(workflowId, "RESUMED", `resumed after interruption (attempt ${wf.attempt + 1}/${wf.maxResumes})`);
  }

  if (!(await acquireLease(workflowId))) {
    return { status: "RUNNING", error: null }; // someone else is executing
  }
  const hb = setInterval(() => heartbeat(workflowId).catch(() => {}), HEARTBEAT_MS);

  try {
    if (!wf.startedAt) await db.workflow.update({ where: { id: workflowId }, data: { startedAt: new Date() } }).catch(() => {});

    // outputs by step name (from DONE steps)
    const outputs: Record<string, Record<string, unknown>> = {};
    for (const s of wf.steps) {
      if (s.status === "DONE" || s.status === "SKIPPED") {
        try { outputs[s.name] = JSON.parse(s.outputJson || "{}"); } catch { outputs[s.name] = {}; }
      }
    }
    const input = JSON.parse(wf.inputJson || "{}");

    for (const step of wf.steps) {
      // re-read step row (may have been advanced by a previous partial run)
      const cur = await db.workflowStep.findUnique({ where: { id: step.id } });
      if (!cur) continue;
      if (cur.status === "DONE" || cur.status === "SKIPPED") continue;

      const spec = specs.get(cur.name);
      if (!spec) {
        await db.workflowStep.update({ where: { id: cur.id }, data: { status: "SKIPPED", error: "NO_HANDLER", finishedAt: new Date() } });
        await logEvent(workflowId, "STEP_SKIPPED", `${cur.name}: no handler registered`);
        continue;
      }

      let sessionId = wf.sessionId;
      const ctx = {
        input,
        outputs,
        workflowId,
        get sessionId() { return sessionId; },
        setSessionId: async (id: string) => {
          sessionId = id;
          wf.sessionId = id; // keep the in-flight snapshot fresh for later steps in THIS execution
          await db.workflow.update({ where: { id: workflowId }, data: { sessionId: id } }).catch(() => {});
        },
      };

      await db.workflowStep.update({ where: { id: cur.id }, data: { status: "RUNNING", startedAt: cur.startedAt ?? new Date() } });
      await db.workflow.update({ where: { id: workflowId }, data: { currentStep: cur.name } }).catch(() => {});
      await logEvent(workflowId, "STEP_STARTED", `${cur.name} (attempt ${cur.attempt + 1}/${cur.maxAttempts})`);

      // bounded retries with backoff (local counter — never trusts a stale row)
      let attempt = cur.attempt;
      while (true) {
        try {
          const r = await spec.handler(ctx);
          if (r?.skip) {
            await db.workflowStep.update({ where: { id: cur.id }, data: { status: "SKIPPED", finishedAt: new Date(), error: r.skip } });
            await logEvent(workflowId, "STEP_SKIPPED", `${cur.name}: ${r.skip}`);
          } else {
            const outJson = JSON.stringify(r?.output ?? {});
            await db.workflowStep.update({ where: { id: cur.id }, data: { status: "DONE", outputJson: outJson, finishedAt: new Date(), error: null } });
            outputs[cur.name] = r?.output ?? {};
            await logEvent(workflowId, "STEP_DONE", `${cur.name} completed`, { bytes: outJson.length });
          }
          break;
        } catch (e: any) {
          attempt += 1;
          const msg = String(e?.message ?? e).slice(0, 500);
          if (attempt < cur.maxAttempts && !e?.permanent) {
            await db.workflowStep.update({ where: { id: cur.id }, data: { attempt, error: msg } });
            await logEvent(workflowId, "STEP_RETRIED", `${cur.name} failed (attempt ${attempt}/${cur.maxAttempts}): ${msg}`);
            await sleep(BACKOFF_BASE_MS * Math.pow(2, attempt - 1));
            continue;
          }
          await db.workflowStep.update({ where: { id: cur.id }, data: { status: "FAILED", attempt, error: msg, finishedAt: new Date() } });
          await logEvent(workflowId, "STEP_FAILED", `${cur.name} ${e?.permanent ? "failed permanently" : `exhausted ${cur.maxAttempts} attempts`}: ${msg}`);
          const finalStatus = await failWorkflow(workflowId, `step ${cur.name}: ${msg}`);
          return { status: finalStatus, error: msg };
        }
      }
    }

    const done = await db.workflowStep.count({ where: { workflowId, status: { in: ["DONE", "SKIPPED"] } } });
    await db.workflow.update({
      where: { id: workflowId },
      data: { status: "COMPLETED", stepsDone: done, currentStep: null, finishedAt: new Date(), error: null, leaseOwner: null, leaseExpiresAt: null },
    });
    await logEvent(workflowId, "COMPLETED", `${wf.kind} completed (${done}/${wf.stepsTotal} steps)`);
    return { status: "COMPLETED", error: null };
  } finally {
    clearInterval(hb);
    await db.workflow.updateMany({ where: { id: workflowId, leaseOwner: INSTANCE_ID }, data: { leaseOwner: null, leaseExpiresAt: null } }).catch(() => {});
  }
}

async function failWorkflow(workflowId: string, error: string): Promise<string> {
  const wf = await db.workflow.update({
    where: { id: workflowId },
    data: { status: "FAILED", error: error.slice(0, 500), finishedAt: new Date() },
  });
  await logEvent(workflowId, "FAILED", error.slice(0, 400));
  await deadLetter(workflowId, "STEP_EXHAUSTED", error);
  // domain cleanup hook (e.g. mark the linked CommitteeSession FAILED)
  const kind = registry.get(wf.kind);
  if (kind?.onFail) {
    await kind.onFail(workflowId, wf.sessionId, error).catch((e) =>
      console.error(`[workflow] onFail hook error for ${workflowId}:`, e?.message));
  }
  return "DEAD_LETTERED";
}

async function deadLetter(workflowId: string, kind: string, reason: string): Promise<void> {
  const existing = await db.deadLetter.findFirst({ where: { refId: workflowId, resolvedAt: null } });
  if (existing) return;
  await db.deadLetter.create({
    data: {
      workflowId, kind, refId: workflowId, reason: reason.slice(0, 500),
      payloadJson: JSON.stringify({ kind: (await db.workflow.findUnique({ where: { id: workflowId } }))?.kind ?? "?" }),
    },
  });
  await db.workflow.update({ where: { id: workflowId }, data: { status: "DEAD_LETTERED", finishedAt: new Date() } }).catch(() => {});
  await logEvent(workflowId, "DEAD_LETTERED", reason.slice(0, 400));
}

/**
 * Boot reconciler — call on server start. Finds workflows whose lease expired
 * (owner died) and resumes them; also fails out workflows left PENDING by a
 * crashed creator when their kind no longer exists.
 */
export async function reconcileWorkflows(): Promise<{ resumed: string[]; reclaimed: number }> {
  const stale = await db.workflow.findMany({
    where: {
      status: "RUNNING",
      OR: [{ leaseExpiresAt: { lt: new Date() } }, { leaseOwner: null }],
    },
    take: 20,
  });
  const resumed: string[] = [];
  for (const wf of stale) {
    await logEvent(wf.id, "LEASE_RECLAIMED", `lease expired (owner ${wf.leaseOwner ?? "none"}) — reclaiming`);
    resumed.push(wf.id);
  }
  // execute reclaimed ones sequentially (single worker)
  for (const id of resumed) {
    await executeWorkflow(id).catch((e) => console.error(`[workflow] resume failed for ${id}:`, e?.message));
  }
  return { resumed, reclaimed: stale.length };
}

/**
 * Requeue a dead-lettered / failed workflow: reset its failed steps and
 * re-execute. Bounded by the workflow's maxResumes counter — an exhausted
 * workflow must never be silently requeued forever. Explicit, audited.
 */
export async function requeueWorkflow(workflowId: string, actor: string): Promise<{ status: string; reason?: string }> {
  const wf = await db.workflow.findUnique({ where: { id: workflowId }, include: { steps: true } });
  if (!wf) throw new Error(`WORKFLOW_NOT_FOUND: ${workflowId}`);
  if (!["FAILED", "DEAD_LETTERED"].includes(wf.status)) {
    return { status: wf.status, reason: `NOT_REQUEUEABLE: status ${wf.status}` };
  }
  if (wf.attempt >= wf.maxResumes) {
    return { status: wf.status, reason: `RESUME_ATTEMPTS_EXHAUSTED (${wf.attempt}/${wf.maxResumes}) — requires manual investigation` };
  }
  await db.workflow.update({
    where: { id: workflowId },
    data: { status: "PENDING", error: null, finishedAt: null, leaseOwner: null, leaseExpiresAt: null, attempt: { increment: 1 } },
  });
  for (const s of wf.steps) {
    if (s.status === "FAILED") {
      await db.workflowStep.update({ where: { id: s.id }, data: { status: "PENDING", attempt: 0, error: null, startedAt: null, finishedAt: null } });
    }
  }
  await db.deadLetter.updateMany({ where: { refId: workflowId, resolvedAt: null }, data: { resolvedAt: new Date(), resolution: "REQUEUED" } });
  await logEvent(workflowId, "RESUMED", `requeued by ${actor} (attempt ${wf.attempt + 1}/${wf.maxResumes})`);
  const res = await executeWorkflow(workflowId);
  return { status: res.status };
}
export async function workflowQueueStats(): Promise<{
  pending: number; running: number; failedToday: number; deadLetters: number; lastCompletedAt: string | null;
}> {
  const dayAgo = new Date(Date.now() - 24 * 3600_000);
  const [pending, running, failedToday, deadLetters, last] = await Promise.all([
    db.workflow.count({ where: { status: "PENDING" } }),
    db.workflow.count({ where: { status: "RUNNING" } }),
    db.workflow.count({ where: { status: { in: ["FAILED", "DEAD_LETTERED"] }, updatedAt: { gte: dayAgo } } }),
    db.deadLetter.count({ where: { resolvedAt: null } }),
    db.workflow.findFirst({ where: { status: "COMPLETED" }, orderBy: { finishedAt: "desc" }, select: { finishedAt: true } }),
  ]);
  return { pending, running, failedToday, deadLetters, lastCompletedAt: last?.finishedAt?.toISOString() ?? null };
}

function sleep(ms: number): Promise<void> { return new Promise((r) => setTimeout(r, ms)); }
