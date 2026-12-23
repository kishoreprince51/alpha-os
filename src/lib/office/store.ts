/**
 * Office persistence helpers — tasks + noticeboard posts.
 * Server-only. Every helper emits a real bus event for SSE subscribers.
 */
import { db } from "@/lib/db";
import { emit } from "@/lib/office/bus";
import { TASK_STATE } from "@/lib/office/roster";
import { indexDocument } from "@/lib/office/knowledge";

const now = () => new Date().toISOString();

/** Start a real task for an agent (state changes immediately). */
export async function startTask(agentRole: string, kind: string, title: string, detail: unknown = {}) {
  const t = await db.officeTask.create({
    data: { agentRole, kind, title, status: "RUNNING", detailJson: JSON.stringify(detail) },
  });
  emit({ type: "task", taskId: t.id, agentRole, kind, status: "RUNNING", title, ts: now() });
  emit({ type: "agent-state", role: agentRole, state: TASK_STATE[kind] ?? "ANALYSING", ts: now() });
  return t;
}

/** Complete (or fail) a task. */
export async function endTask(
  id: string, status: "COMPLETED" | "FAILED", detail: unknown = {}, sessionId?: string,
) {
  const t = await db.officeTask.update({
    where: { id },
    data: { status, completedAt: new Date(), detailJson: JSON.stringify(detail), sessionId: sessionId ?? null },
  });
  emit({ type: "task", taskId: id, agentRole: t.agentRole, kind: t.kind, status, title: t.title, ts: now() });
  emit({
    type: "agent-state",
    role: t.agentRole,
    state: status === "COMPLETED" ? "COMPLETED" : "ERROR",
    ts: now(),
  });
  return t;
}

export async function postNoticeboard(entry: {
  kind: string; title: string; body: string; source?: string;
  dataLabel?: string; payload?: unknown; pinned?: boolean;
}) {
  const p = await db.noticeboardPost.create({
    data: {
      kind: entry.kind,
      title: entry.title.slice(0, 200),
      body: entry.body,
      payloadJson: JSON.stringify(entry.payload ?? {}),
      source: entry.source ?? "SYSTEM",
      dataLabel: entry.dataLabel ?? "SIMULATED",
      pinned: entry.pinned ?? false,
    },
  });
  emit({ type: "noticeboard", postId: p.id, kind: p.kind, title: p.title, ts: now() });
  // CEO knowledge base: every noticeboard post becomes retrievable (best-effort).
  indexDocument({
    refType: "NOTICEBOARD", refId: p.id,
    text: `${p.title}\n${p.body}`.slice(0, 8000),
    visibility: "OFFICE",
  }).catch(() => { /* indexing is never allowed to break a post */ });
  return p;
}
