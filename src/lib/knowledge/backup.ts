import "server-only";
import fs from "node:fs";
import path from "node:path";
import { db } from "@/lib/db";
import { exportVectorStore, importVectorStore } from "./vectorstore";
import { rebuildKeywordIndex } from "./keyword";

/**
 * Knowledge base backup & restore (documents, chunks, vector records,
 * collection metadata). Writes a single restorable JSON file on local disk.
 * Restore is idempotent (upsert by primary key / chunk id) and rebuilds the
 * keyword index afterwards.
 */

export function backupDir(): string {
  const dir = process.env.ALPHA_KNOWLEDGE_BACKUP_DIR || path.join(process.cwd(), "data", "backups", "knowledge");
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export async function backupKnowledge(opts: { filePath?: string } = {}): Promise<{ ok: boolean; filePath?: string; documents: number; chunks: number; vectors: number; error?: string }> {
  try {
    const vec = await exportVectorStore();
    if (!vec.ok) return { ok: false, documents: 0, chunks: 0, vectors: 0, error: vec.error };
    const [documents, chunks] = await Promise.all([
      db.knowledgeDocument.findMany({ orderBy: { createdAt: "asc" } }),
      db.knowledgeChunkK.findMany({ orderBy: { createdAt: "asc" } }),
    ]);
    const payload = {
      kind: "alpha_os_knowledge_backup",
      version: 2,
      exportedAt: new Date().toISOString(),
      documents,
      chunks,
      vectorStore: vec.data,
    };
    const filePath = opts.filePath ?? path.join(backupDir(), `knowledge-backup-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
    if (!fs.existsSync(path.dirname(filePath))) fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify(payload), "utf8");
    fs.statSync(filePath);
    return { ok: true, filePath, documents: documents.length, chunks: chunks.length, vectors: vec.data?.records?.length ?? 0 };
  } catch (e) {
    return { ok: false, documents: 0, chunks: 0, vectors: 0, error: String((e as Error)?.message ?? e).slice(0, 300) };
  }
}

export async function restoreKnowledge(input: { filePath: string } | { payload: any }): Promise<{
  ok: boolean; documents: number; chunks: number; vectors: number; error?: string;
}> {
  try {
    let payload: any;
    if ("filePath" in input) {
      if (!input.filePath || !fs.existsSync(input.filePath)) return { ok: false, documents: 0, chunks: 0, vectors: 0, error: "BACKUP_FILE_NOT_FOUND" };
      payload = JSON.parse(fs.readFileSync(input.filePath, "utf8"));
    } else {
      payload = input.payload;
    }
    if (!payload || payload.kind !== "alpha_os_knowledge_backup") {
      return { ok: false, documents: 0, chunks: 0, vectors: 0, error: "INVALID_BACKUP_FORMAT" };
    }
    let documents = 0, chunks = 0;
    for (const d of payload.documents ?? []) {
      const data = { ...d };
      delete data.id;
      await db.knowledgeDocument.upsert({
        where: { id: d.id },
        create: { id: d.id, ...data },
        update: data,
      });
      documents++;
    }
    for (const c of payload.chunks ?? []) {
      const doc = await db.knowledgeDocument.findUnique({ where: { id: c.documentId }, select: { id: true } });
      if (!doc) continue; // orphan chunk in backup — skip rather than violate FK
      const data = { ...c };
      delete data.id;
      await db.knowledgeChunkK.upsert({
        where: { id: c.id },
        create: { id: c.id, ...data },
        update: data,
      });
      chunks++;
    }
    const vec = await importVectorStore(payload.vectorStore);
    if (!vec.ok) return { ok: false, documents, chunks, vectors: 0, error: vec.error };
    await rebuildKeywordIndex();
    return { ok: true, documents, chunks, vectors: vec.records };
  } catch (e) {
    return { ok: false, documents: 0, chunks: 0, vectors: 0, error: String((e as Error)?.message ?? e).slice(0, 300) };
  }
}

export function listKnowledgeBackups(): Array<{ name: string; path: string; size: number; createdAt: string }> {
  try {
    const dir = backupDir();
    return fs.readdirSync(dir)
      .filter((f) => f.endsWith(".json"))
      .map((f) => {
        const p = path.join(dir, f);
        const st = fs.statSync(p);
        return { name: f, path: p, size: st.size, createdAt: st.mtime.toISOString() };
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch { return []; }
}
