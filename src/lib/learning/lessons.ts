/**
 * LESSON + SEMANTIC MEMORY — Layer A/C.
 *
 * Every lesson must be traceable to real trade IDs and has an explicit
 * lifecycle: PROPOSED → VERIFIED → ACTIVE → UNDER_REVIEW → STALE → ARCHIVED.
 *
 * Automatic promotion stops at VERIFIED (research memory). ACTIVE — the state
 * that can influence procedures — requires an explicit human promotion with
 * evidence thresholds met. One-trade observations cannot become VERIFIED.
 * Contradictory lessons on the same scope/regime are both moved to
 * UNDER_REVIEW so they can never be applied simultaneously.
 */
import "server-only";
import { createHash } from "node:crypto";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { lessonConfidence, sanitizeLessonText } from "./labels";

export const LESSON_STATUSES = ["PROPOSED", "VERIFIED", "ACTIVE", "UNDER_REVIEW", "STALE", "ARCHIVED"] as const;
export type LessonStatus = (typeof LESSON_STATUSES)[number];

const ALLOWED: Record<string, LessonStatus[]> = {
  PROPOSED: ["VERIFIED", "UNDER_REVIEW", "ARCHIVED"],
  VERIFIED: ["ACTIVE", "UNDER_REVIEW", "STALE", "ARCHIVED"],
  ACTIVE: ["UNDER_REVIEW", "STALE", "ARCHIVED"],
  UNDER_REVIEW: ["PROPOSED", "VERIFIED", "ARCHIVED", "STALE"],
  STALE: ["VERIFIED", "ARCHIVED", "UNDER_REVIEW"],
  ARCHIVED: ["PROPOSED"], // explicit restore, re-enters review as PROPOSED
};

export const MIN_EVIDENCE_FOR_VERIFIED = 5;
export const MIN_EVIDENCE_FOR_ACTIVE = 10;
export const MIN_CONFIDENCE_FOR_ACTIVE = 0.25;

export function lessonKeyOf(input: { scope?: string | null; regime?: string | null; statement: string }): string {
  const norm = String(input.statement ?? "").toLowerCase().replace(/\s+/g, " ").trim().slice(0, 300);
  return createHash("sha1")
    .update(`${input.scope ?? "ALL"}|${input.regime ?? "ALL"}|${norm}`)
    .digest("hex");
}

export type UpsertLessonInput = {
  title: string;
  statement: string;
  kind?: "SEMANTIC" | "PROCEDURAL";
  polarity?: "POSITIVE" | "NEGATIVE" | "NEUTRAL";
  scope?: string | null;
  regime?: string | null;
  sourceTradeIds: string[];
  contradictingTradeIds?: string[];
  rValues?: number[];
  confidence?: number;
  limitations?: string;
  createdBy?: string;
  revalidateAfterDays?: number;
};

export async function upsertLesson(input: UpsertLessonInput) {
  const source = Array.from(new Set((input.sourceTradeIds ?? []).filter(Boolean)));
  if (!source.length) {
    // No evidence → no lesson. This is the anti-fabrication gate.
    return { ok: false as const, error: "NO_SOURCE_EVIDENCE" };
  }
  const clean = sanitizeLessonText(input.statement);
  if (!clean.ok) return { ok: false as const, error: clean.reason ?? "INVALID_STATEMENT", text: clean.text };
  const title = sanitizeLessonText(input.title, 160);
  if (!title.ok) return { ok: false as const, error: title.reason ?? "INVALID_TITLE" };

  const contradicting = Array.from(new Set((input.contradictingTradeIds ?? []).filter(Boolean)));
  const confidence = input.confidence ?? lessonConfidence(input.rValues ?? [], contradicting.length);
  const key = lessonKeyOf({ scope: input.scope, regime: input.regime, statement: clean.text });
  const existing = await db.learningLesson.findUnique({ where: { lessonKey: key } });

  const status: LessonStatus = existing?.status && existing.status !== "ARCHIVED"
    ? (existing.status as LessonStatus)
    : source.length >= MIN_EVIDENCE_FOR_VERIFIED && confidence > 0 ? "VERIFIED" : "PROPOSED";
  const revalidate = new Date(Date.now() + (input.revalidateAfterDays ?? 90) * 86400_000);

  const row = existing
    ? await db.learningLesson.update({
        where: { id: existing.id },
        data: {
          title: title.text, statement: clean.text,
          kind: input.kind ?? existing.kind, polarity: input.polarity ?? existing.polarity,
          sourceTradeIdsJson: JSON.stringify(Array.from(new Set([...(JSON.parse(existing.sourceTradeIdsJson || "[]") as string[]), ...source]))),
          contradictingTradeIdsJson: JSON.stringify(contradicting),
          evidenceCount: new Set([...(JSON.parse(existing.sourceTradeIdsJson || "[]") as string[]), ...source]).size,
          confidence, limitations: input.limitations ?? existing.limitations,
          version: existing.version + (existing.statement === clean.text ? 0 : 1),
          lastValidatedAt: new Date(), revalidateAfter: revalidate,
        },
      })
    : await db.learningLesson.create({
        data: {
          lessonKey: key, title: title.text, statement: clean.text,
          kind: input.kind ?? "SEMANTIC", polarity: input.polarity ?? "NEUTRAL", status,
          strategyScope: input.scope ?? null, regime: input.regime ?? null,
          sourceTradeIdsJson: JSON.stringify(source),
          contradictingTradeIdsJson: JSON.stringify(contradicting),
          evidenceCount: source.length, confidence,
          limitations: input.limitations ?? null,
          createdBy: input.createdBy ?? "TRADE_LEARNING_REVIEWER",
          lastValidatedAt: new Date(), revalidateAfter: revalidate,
        },
      });

  await audit(input.createdBy ?? "AGENT:TRADE_LEARNING_REVIEWER", "LEARNING_LESSON_UPSERTED", "LearningLesson", row.id,
    `${row.title} [${row.status}] evidence=${row.evidenceCount} confidence=${row.confidence}`, { source });

  const conflicts = await detectConflicts(row.id);
  return { ok: true as const, lesson: row, status: row.status, conflicts };
}

/** Opposite-polarity findings on the same scope+regime cannot both be applied. */
export async function detectConflicts(lessonId?: string) {
  const rows = await db.learningLesson.findMany({
    where: { status: { in: ["PROPOSED", "VERIFIED", "ACTIVE"] }, polarity: { in: ["POSITIVE", "NEGATIVE"] } },
    orderBy: { updatedAt: "desc" }, take: 400,
  });
  const groups = new Map<string, typeof rows>();
  for (const r of rows) {
    const key = `${r.kind}|${r.strategyScope ?? "ALL"}|${r.regime ?? "ALL"}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  const conflicts: Array<{ key: string; ids: string[]; detail: string }> = [];
  for (const [key, group] of groups) {
    const pos = group.filter((g) => g.polarity === "POSITIVE");
    const neg = group.filter((g) => g.polarity === "NEGATIVE");
    if (pos.length && neg.length) {
      const ids = [...pos.map((p) => p.id), ...neg.map((n) => n.id)];
      conflicts.push({ key, ids, detail: `${pos.length} positive vs ${neg.length} negative finding(s) on ${key}` });
      for (const g of group) {
        if (g.status !== "UNDER_REVIEW") {
          await db.learningLesson.update({
            where: { id: g.id },
            data: { status: "UNDER_REVIEW", lastValidatedAt: new Date() },
          }).catch(() => {});
          await db.learningLesson.update({
            where: { id: g.id },
            data: { limitations: `${g.limitations ?? ""} | CONFLICT: opposing evidence on ${key}; both findings are quarantined pending review`.trim() },
          }).catch(() => {});
        }
      }
    }
  }
  return conflicts.filter((c) => !lessonId || c.ids.includes(lessonId));
}

export async function transitionLesson(lessonId: string, to: LessonStatus, actor: string, note?: string) {
  const row = await db.learningLesson.findUnique({ where: { id: lessonId } });
  if (!row) return { ok: false as const, error: "LESSON_NOT_FOUND" };
  if (!LESSON_STATUSES.includes(to)) return { ok: false as const, error: "UNKNOWN_STATUS" };
  if (!(ALLOWED[row.status] ?? []).includes(to)) {
    return { ok: false as const, error: "ILLEGAL_TRANSITION", detail: `${row.status} → ${to}` };
  }
  if (to === "ACTIVE") {
    if (row.evidenceCount < MIN_EVIDENCE_FOR_ACTIVE) {
      return { ok: false as const, error: "INSUFFICIENT_EVIDENCE",
               detail: `${row.evidenceCount} observations < ${MIN_EVIDENCE_FOR_ACTIVE}` };
    }
    if (row.confidence < MIN_CONFIDENCE_FOR_ACTIVE) {
      return { ok: false as const, error: "LOW_CONFIDENCE",
               detail: `confidence ${row.confidence} < ${MIN_CONFIDENCE_FOR_ACTIVE}` };
    }
    if (await db.learningLesson.count({
      where: { status: "ACTIVE", strategyScope: row.strategyScope, regime: row.regime, polarity: { not: row.polarity } },
    })) {
      return { ok: false as const, error: "CONFLICTING_ACTIVE_LESSON",
               detail: "an opposite ACTIVE finding exists for this scope/regime — resolve the conflict first" };
    }
    if (!["OWNER_WEB", "OWNER_TELEGRAM"].includes(actor)) {
      return { ok: false as const, error: "HUMAN_APPROVAL_REQUIRED",
               detail: "ACTIVE lessons influence procedures and require the owner" };
    }
  }
  const updated = await db.learningLesson.update({
    where: { id: lessonId },
    data: {
      status: to, lastValidatedAt: new Date(),
      archivedAt: to === "ARCHIVED" ? new Date() : null,
      limitations: note ? `${row.limitations ?? ""} | ${note}`.trim() : row.limitations,
    },
  });
  await audit(actor, "LEARNING_LESSON_TRANSITION", "LearningLesson", lessonId,
    `${row.status} → ${to}: ${row.title}`, { note });
  return { ok: true as const, lesson: updated };
}

/** Revalidation sweep: stale after the declared expiry, never silently ignored. */
export async function expireLessons(now = new Date()) {
  const due = await db.learningLesson.findMany({
    where: { revalidateAfter: { lt: now }, status: { in: ["VERIFIED", "ACTIVE"] } },
    take: 200,
  });
  for (const l of due) {
    await db.learningLesson.update({
      where: { id: l.id },
      data: { status: "STALE", lastValidatedAt: now },
    }).catch(() => {});
    await audit("AGENT:TRADE_LEARNING_REVIEWER", "LEARNING_LESSON_STALE", "LearningLesson", l.id,
      `${l.title} passed its revalidation date`, { revalidateAfter: l.revalidateAfter });
  }
  return due.length;
}

export async function listLessons(status?: string) {
  return db.learningLesson.findMany({
    where: status ? { status } : {},
    orderBy: [{ status: "asc" }, { updatedAt: "desc" }], take: 300,
  });
}
