import "server-only";

import { db } from "@/lib/db";

import { canProcess } from "@/lib/compliance";

import { ingestDocument } from "@/lib/knowledge/ingestion";



// Anonymize: remove original title/author from generated content; replace with neutral refs.

export function anonymizeContent(content: string, source: { id: string; title: string; author?: string | null }): string {

  let out = content;

  if (source.title) out = out.split(source.title).join(`[Knowledge Source ${source.id}]`);

  if (source.author) out = out.split(source.author).join("the original author");

  // Generic guard: strip common bibliographic patterns.

  out = out.replace(/\b(ISBN|isbn)\s*[:\-]?\s*[\d\-Xx]{8,}/g, "");

  return out;

}



export async function createSource(input: {

  title: string; author?: string; publisher?: string; edition?: string; isbn?: string;

  sourceUrl?: string; sourceType?: string; discoveryMethod?: string; localFilePath?: string;

  ocrRequired?: boolean; relevanceScore?: number; proposedScope?: string;

}) {

  const src = await db.knowledgeSource.create({

    data: {

      title: input.title,

      author: input.author ?? null,

      publisher: input.publisher ?? null,

      edition: input.edition ?? null,

      isbn: input.isbn ?? null,

      sourceUrl: input.sourceUrl ?? null,

      sourceType: input.sourceType ?? "BOOK",

      discoveryMethod: input.discoveryMethod ?? "OWNER_UPLOAD",

      acquisitionStatus: "REGISTERED",

      complianceStatus: "PENDING",

      ocrRequired: input.ocrRequired ?? false,

      localFilePath: input.localFilePath ?? null,

      relevanceScore: input.relevanceScore ?? 0,

      proposedScope: input.proposedScope ?? "",

    },

  });

  await db.sourceProvenance.create({

    data: {

      sourceId: src.id,

      originalTitle: input.title,

      originalAuthor: input.author ?? null,

      originalPublisher: input.publisher ?? null,

      edition: input.edition ?? null,

      isbn: input.isbn ?? null,

      originalUrl: input.sourceUrl ?? null,

      acquisitionMethod: input.discoveryMethod ?? "OWNER_UPLOAD",

    },

  });

  return { ok: true, source: src };

}



export async function processSource(sourceId: string, input: {

  extractedText: string;

  neutralTitle: string;

  category?: string;

  collection?: string;

  formulaText?: string;

  strategyName?: string;

  indicatorName?: string;

}) {

  const ok = await canProcess(sourceId);

  if (!ok) return { ok: false, error: "COMPLIANCE_GATE_BLOCKED" };

  const src = await db.knowledgeSource.findUnique({ where: { id: sourceId } });

  if (!src) return { ok: false, error: "NOT_FOUND" };



  const job = await db.documentationJob.create({

    data: { sourceId, stage: "QUEUED", status: "RUNNING", startedAt: new Date(), progress: 5 },

  });



  try {

    await db.documentationJob.update({ where: { id: job.id }, data: { stage: "ANONYMIZE", progress: 40 } });

    const anonymized = purifyContent(anonymizeContent(input.extractedText, { id: src.id, title: src.title, author: src.author }), { title: src.title, author: src.author, publisher: src.publisher });



    await db.documentationJob.update({ where: { id: job.id }, data: { stage: "PUBLISH", progress: 80 } });

    const collection = input.collection && isValidCollection(input.collection) ? input.collection : "STRATEGY_RESEARCH";

    const res = await ingestDocument({

      collection,

      title: input.neutralTitle,

      content: anonymized,

      sourceUrl: null, // do not expose original URL in ordinary doc

      sourceType: "INTERNAL",

      validationStatus: "UNVERIFIED",

      trustLevel: "REVIEWED",

      verified: false,

      knowledgeLayer: "SOURCE",

      evidenceLabel: "SOURCE_SUPPORTED",

      formulaText: input.formulaText ?? null,

      strategyName: input.strategyName ?? null,

      indicatorName: input.indicatorName ?? null,

      metadata: {

        sourceId: src.id,

        kind: "documentation",

        // neutral provenance ref (no bibliographic identity)

        provenanceRef: `source:${src.id}`,

      },

    });



    await db.documentationJob.update({

      where: { id: job.id },

      data: { stage: "DONE", status: "COMPLETED", progress: 100, completedAt: new Date(), documentId: res.documentId ?? null },

    });



    // link document to source

    if (res.documentId) {

      await db.knowledgeDocument.update({ where: { id: res.documentId }, data: { sourceId: src.id } }).catch(() => {});

    }



    await db.knowledgeSource.update({ where: { id: sourceId }, data: { acquisitionStatus: "APPROVED" } });



    return { ok: true, documentId: res.documentId, jobId: job.id, status: res.status };

  } catch (e) {

    await db.documentationJob.update({ where: { id: job.id }, data: { stage: "FAILED", status: "FAILED", error: String((e as Error)?.message ?? e) } });

    return { ok: false, error: String((e as Error)?.message ?? e) };

  }

}



function isValidCollection(v: string): boolean {

  const { isCollection } = require("@/lib/knowledge/collections");

  return isCollection(v);

}



export async function listDocumentationJobs(filter?: { status?: string; sourceId?: string }) {

  const where: any = {};

  if (filter?.status) where.status = filter.status;

  if (filter?.sourceId) where.sourceId = filter.sourceId;

  return db.documentationJob.findMany({ where, orderBy: { createdAt: "desc" } });

}



export function detectChapters(text: string): { title: string; content: string; index: number }[] {

  const lines = text.split(/\n/);

  const chapters: { title: string; content: string; index: number }[] = [];

  let current: { title: string; content: string; index: number } | null = null;

  let idx = 0;

  for (const line of lines) {

    const m = line.match(/^#{1,3}\s+(.+)$/) || line.match(/^(Chapter|Section)\s+\d+[.:\s].*$/i);

    if (m) {

      if (current) chapters.push(current);

      current = { title: (m[1] ?? line).trim(), content: "", index: idx++ };

    } else {

      if (!current) current = { title: "Introduction", content: "", index: idx++ };

      current.content += line + "\n";

    }

  }

  if (current) chapters.push(current);

  if (chapters.length === 0) chapters.push({ title: "Document", content: text, index: 0 });

  return chapters;

}



export function extractFormulas(text: string): string[] {

  const formulas = new Set<string>();

  const mathRegex = /[A-Za-z_][A-Za-z0-9_]*\s*=\s*[^\n]{3,80}/g;

  let m;

  while ((m = mathRegex.exec(text)) !== null) formulas.add(m[0].trim());

  // LaTeX-style

  const latex = text.match(/\$\$?[\s\S]+?\$\$?/g);

  if (latex) latex.forEach((l) => formulas.add(l.trim()));

  return [...formulas].slice(0, 50);

}



export function extractConcepts(text: string): string[] {

  const concepts = new Set<string>();

  const headings = text.match(/^#{1,4}\s+.+$/gm);

  if (headings) headings.forEach((h) => concepts.add(h.replace(/^#+\s*/, "").trim()));

  // Capitalized multi-word phrases

  const phrases = text.match(/\b[A-Z][a-z]+(?:\s+[A-Z][a-z]+){1,3}\b/g);

  if (phrases) phrases.slice(0, 40).forEach((p) => concepts.add(p));

  return [...concepts].slice(0, 60);

}



export function extractIndicators(text: string): string[] {

  const known = ["RSI","MACD","ATR","ADX","SMA","EMA","WMA","VWAP","OBV","CCI","ROC","Stochastic","Bollinger","Supertrend","Ichimoku"];

  return known.filter((k) => new RegExp(`\\b${k}\\b`, "i").test(text));

}



export function extractStrategies(text: string): string[] {

  const out = new Set<string>();

  const m = text.match(/(trend[- ]?following|mean[- ]?reversion|breakout|momentum|volatility|arbitrage|pairs trading)/gi);

  if (m) m.forEach((x) => out.add(x.toLowerCase()));

  return [...out];

}



export function qualityReview(content: string): { score: number; issues: string[] } {

  const issues: string[] = [];

  if (content.length < 100) issues.push("content too short");

  if (!/formula|method|assumption|limitation/i.test(content)) issues.push("missing technical sections");

  if (content.includes("undefined")) issues.push("undefined references");

  const score = Math.max(0, 100 - issues.length * 20);

  return { score, issues };

}



export async function detectDuplicates(content: string): Promise<{ title: string; id: string }[]> {

  const { searchKnowledge } = await import("@/lib/knowledge/retrieval");

  const res = await searchKnowledge({ query: content.slice(0, 200), collections: ["STRATEGY_RESEARCH","INDICATOR_RESEARCH","VALIDATED_KNOWLEDGE"], agentRole: "BOSS", topK: 5, mode: "keyword" });

  return res.map((r) => ({ title: r.title, id: r.documentId }));

}



export function purifyContent(content: string, source?: { title?: string | null; author?: string | null; publisher?: string | null }): string {
  let out = content;
  if (source?.title) out = out.split(source.title).join("[Knowledge Source]");
  if (source?.author) out = out.split(source.author).join("the original author");
  if (source?.publisher) out = out.split(source.publisher).join("the publisher");
  const lines = out.split(String.fromCharCode(10));
  const cleaned = lines.filter((ln) => {
    const t = ln.trim();
    if (/^ISBN/i.test(t)) return false;
    if (/^Published by/i.test(t)) return false;
    if (/^Copyright/i.test(t)) return false;
    if (/^All rights reserved/i.test(t)) return false;
    return true;
  });
  return cleaned.join(String.fromCharCode(10));
}


export async function getRestrictedProvenance(sourceId: string) {

  // Permission-controlled: caller must be compliance/audit. Returns full provenance.

  return db.sourceProvenance.findUnique({ where: { sourceId } });

}

