import "server-only";
import { db } from "@/lib/db";
import {
  KNOWLEDGE_AGENTS, DEFAULT_ACCESS, isCollection, KNOWLEDGE_COLLECTIONS,
  agentDepartment, type KnowledgeCollection, type KnowledgeAgent,
} from "./collections";

export type RetrievalPrincipal = "OWNER" | "AGENT";

export type AclDocument = {
  collection: string;
  accessScope?: string | null;
  department?: string | null;
  ownerKey?: string | null;
};

export async function ensureKnowledgePermissions() {
  for (const agent of KNOWLEDGE_AGENTS) {
    const existing = await db.knowledgePermission.count({ where: { agentRole: agent } });
    if (existing > 0) continue;
    const cols = DEFAULT_ACCESS[agent as KnowledgeAgent] ?? [];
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
  return db.knowledgePermission.findMany({ orderBy: [{ agentRole: "asc" }, { collection: "asc" }] });
}

/** Filter collections by access for an agent. If no agentRole, return all. */
export async function allowedCollections(agentRole?: string): Promise<string[]> {
  if (!agentRole) return [...KNOWLEDGE_COLLECTIONS];
  await ensureKnowledgePermissions();
  const rows = await db.knowledgePermission.findMany({ where: { agentRole, granted: true } });
  return rows.map((r) => r.collection);
}

/**
 * Document-level access decision. Enforced server-side for every retrieval:
 *  - collection permission must be granted to the agent;
 *  - OWNER-scope documents are visible to the owner, and to the CEO/BOSS agent
 *    only when the trusted server call sets allowOwnerScope (owner chat);
 *  - DEPARTMENT-scope documents are visible only inside that department
 *    (CEO/BOSS may read all departments for management reporting);
 *  - OFFICE-scope documents are visible to any agent with collection access;
 *  - single-owner tenant isolation: owner reads are scoped to ownerKey.
 */
export function canAccessDocument(
  agentRole: string | undefined,
  doc: AclDocument,
  opts: { principal?: RetrievalPrincipal; allowedCollections?: string[]; allowOwnerScope?: boolean; ownerKey?: string } = {},
): boolean {
  const principal: RetrievalPrincipal = opts.principal ?? (agentRole ? "AGENT" : "OWNER");
  if (principal === "OWNER") {
    const docOwner = doc.ownerKey || "OWNER";
    return docOwner === (opts.ownerKey || "OWNER");
  }
  if (!agentRole) return false; // fail closed for agent reads without a role
  if (opts.allowedCollections) {
    if (!opts.allowedCollections.includes(doc.collection)) return false;
  }
  const scope = String(doc.accessScope ?? "OFFICE").toUpperCase();
  if (scope === "OWNER") {
    const isExecutive = agentRole === "CEO" || agentRole === "BOSS";
    return opts.allowOwnerScope === true && isExecutive;
  }
  if (scope === "DEPARTMENT") {
    const isExecutive = agentRole === "CEO" || agentRole === "BOSS";
    if (isExecutive) return true;
    return (doc.department || "GENERAL") === agentDepartment(agentRole);
  }
  // OFFICE (and unknown scopes default to the most restrictive reading: denied)
  if (scope === "OFFICE") return true;
  return false;
}
