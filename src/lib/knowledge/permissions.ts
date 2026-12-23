import "server-only";
import { db } from "@/lib/db";
import { KNOWLEDGE_AGENTS, DEFAULT_ACCESS, isCollection, KNOWLEDGE_COLLECTIONS, type KnowledgeCollection, type KnowledgeAgent } from "./collections";

export async function ensureKnowledgePermissions() {
  // Seed defaults if empty for an agent.
  for (const agent of KNOWLEDGE_AGENTS) {
    const existing = await db.knowledgePermission.count({ where: { agentRole: agent } });
    if (existing > 0) continue;
    const cols = DEFAULT_ACCESS[agent as KnowledgeAgent] ?? [];
    for (const c of cols) {
      await db.knowledgePermission.upsert({
        where: { agentRole_collection: { agentRole: agent, collection: c } },
        create: { agentRole: agent, collection: c, granted: true, grantedBy: "SYSTEM" },
        update: { granted: true },
      });
    }
    // Ensure all collections have an explicit row (denied by default for non-listed).
    for (const c of KNOWLEDGE_COLLECTIONS) {
      await db.knowledgePermission.upsert({
        where: { agentRole_collection: { agentRole: agent, collection: c } },
        create: { agentRole: agent, collection: c, granted: cols.includes(c as any), grantedBy: "SYSTEM" },
        update: {},
      });
    }
  }
}

export async function canAccess(agentRole: string, collection: string): Promise<boolean> {
  await ensureKnowledgePermissions();
  const row = await db.knowledgePermission.findUnique({
    where: { agentRole_collection: { agentRole, collection } },
  });
  if (!row) return false; // fail closed
  return row.granted === true;
}

export async function grantAccess(agentRole: string, collection: string, grantedBy = "OWNER") {
  if (!isCollection(collection)) return { ok: false, error: "UNKNOWN_COLLECTION" };
  const row = await db.knowledgePermission.upsert({
    where: { agentRole_collection: { agentRole, collection } },
    create: { agentRole, collection, granted: true, grantedBy },
    update: { granted: true, grantedBy },
  });
  return { ok: true, row };
}

export async function revokeAccess(agentRole: string, collection: string, grantedBy = "OWNER") {
  if (!isCollection(collection)) return { ok: false, error: "UNKNOWN_COLLECTION" };
  const row = await db.knowledgePermission.upsert({
    where: { agentRole_collection: { agentRole, collection } },
    create: { agentRole, collection, granted: false, grantedBy },
    update: { granted: false, grantedBy },
  });
  return { ok: true, row };
}

export async function listAccess(agentRole: string) {
  await ensureKnowledgePermissions();
  const rows = await db.knowledgePermission.findMany({ where: { agentRole } });
  return rows.map((r) => ({ collection: r.collection, granted: r.granted, grantedBy: r.grantedBy }));
}

export async function listAllPermissions() {
  await ensureKnowledgePermissions();
  const rows = await db.knowledgePermission.findMany({ orderBy: [{ agentRole: "asc" }, { collection: "asc" }] });
  return rows;
}

// Filter collections by access for an agent. If no agentRole, return all.
export async function allowedCollections(agentRole?: string): Promise<string[]> {
  if (!agentRole) return [...KNOWLEDGE_COLLECTIONS];
  await ensureKnowledgePermissions();
  const rows = await db.knowledgePermission.findMany({ where: { agentRole, granted: true } });
  return rows.map((r) => r.collection);
}
