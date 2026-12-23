import "server-only";
import { db } from "@/lib/db";

export type KnowledgeClass = "SKILL" | "STRATEGY" | "ML" | "GENERAL";

// Classify a document based on its content/metadata.
export function classifyDocument(doc: { title: string; content: string; category?: string; metadataJson?: string }): KnowledgeClass[] {
  const text = `${doc.title} ${doc.content} ${doc.category ?? ""}`.toLowerCase();
  const classes: KnowledgeClass[] = [];
  if (/rsi|macd|atr|vwap|indicator|calculation|skill|capability/.test(text)) classes.push("SKILL");
  if (/strategy|trend|momentum|breakout|arbitrage|backtest|trading rule/.test(text)) classes.push("STRATEGY");
  if (/feature|ml|machine learning|predictive|volatility regime|leakage/.test(text)) classes.push("ML");
  if (classes.length === 0) classes.push("GENERAL");
  // Dedup
  return [...new Set(classes)];
}

export async function classifyAndRoute(documentId: string, opts?: { priority?: string }) {
  const doc = await db.knowledgeDocument.findUnique({ where: { id: documentId } });
  if (!doc) return { ok: false, error: "NOT_FOUND" };
  const classes = classifyDocument(doc);
  await db.knowledgeClassification.create({ data: { documentId, classifications: JSON.stringify(classes), reason: "auto-classified" } });

  const tasks: any[] = [];
  const priority = opts?.priority ?? "MEDIUM";

  for (const cls of classes) {
    let destination = "KIS";
    let action = "publish to approved KIS";
    if (cls === "SKILL") { destination = "SKILL_AGENT"; action = "develop or update skill"; }
    if (cls === "STRATEGY") { destination = "PIA"; action = "strategy research and testing"; }
    if (cls === "ML") { destination = "ML_INTELLIGENCE_AGENT"; action = "feature research"; }

    const task = await db.knowledgeRoutingTask.create({
      data: { documentId, classification: cls, destinationAgent: destination, reason: "classified as " + cls, requiredAction: action, priority, status: "PENDING" },
    });
    tasks.push(task);

    // Agent handoff record.
    await db.agentHandoff.create({ data: { fromAgent: "KNOWLEDGE_CLASSIFICATION", toAgent: destination, documentId, payload: JSON.stringify({ classification: cls, taskId: task.id }) } });

    // PIA intake for strategy.
    if (cls === "STRATEGY") {
      await db.piaIntake.create({ data: { documentId, status: "PENDING", assignedAgents: JSON.stringify(["STRATEGY_AGENT","ML_INTELLIGENCE_AGENT"]) } });
    }
  }

  return { ok: true, classifications: classes, tasks };
}

export async function listRoutingTasks(filter?: { status?: string; destinationAgent?: string; documentId?: string }) {
  const where: any = {};
  if (filter?.status) where.status = filter.status;
  if (filter?.destinationAgent) where.destinationAgent = filter.destinationAgent;
  if (filter?.documentId) where.documentId = filter.documentId;
  return db.knowledgeRoutingTask.findMany({ where, orderBy: { createdAt: "desc" } });
}

export async function updateRoutingTask(id: string, patch: any) {
  const data: any = {};
  if (patch.status) data.status = patch.status;
  if (patch.result) data.result = patch.result;
  if (patch.status === "COMPLETED") data.completedAt = new Date();
  return db.knowledgeRoutingTask.update({ where: { id }, data });
}

export async function listPiaIntakes(filter?: { status?: string }) {
  const where: any = {};
  if (filter?.status) where.status = filter.status;
  return db.piaIntake.findMany({ where, orderBy: { createdAt: "desc" } });
}

export async function updatePiaIntake(id: string, patch: any) {
  const data: any = {};
  if (patch.status) data.status = patch.status;
  if (patch.notes) data.notes = patch.notes;
  if (patch.assignedAgents) data.assignedAgents = JSON.stringify(patch.assignedAgents);
  return db.piaIntake.update({ where: { id }, data });
}

export async function listHandoffs(filter?: { fromAgent?: string; toAgent?: string }) {
  const where: any = {};
  if (filter?.fromAgent) where.fromAgent = filter.fromAgent;
  if (filter?.toAgent) where.toAgent = filter.toAgent;
  return db.agentHandoff.findMany({ where, orderBy: { createdAt: "desc" } });
}
