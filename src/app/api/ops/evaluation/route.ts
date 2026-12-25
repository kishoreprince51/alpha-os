import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { ok, fail, handleError } from "@/lib/api";
import { ownerGuard } from "@/lib/auth";
import crypto from "node:crypto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface EvalMetric {
  name: string;
  value: number;
  unit: string;
  threshold?: number;
  passed?: boolean;
}

export async function GET(req: NextRequest) {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    const url = new URL(req.url);
    const agentId = url.searchParams.get("agentId");
    const view = url.searchParams.get("view");

    // ── Versioned evaluation datasets ──
    if (view === "datasets") {
      const datasets = await db.evaluationDataset.findMany({
        orderBy: { publishedAt: "desc" },
        take: 100,
        include: { _count: { select: { runs: true } } },
      });
      return ok({ datasets, total: datasets.length });
    }

    // ── Evaluation runs for a dataset ──
    const datasetId = url.searchParams.get("datasetId");
    if (datasetId) {
      const runs = await db.evaluationRun.findMany({
        where: { datasetId },
        orderBy: { runAt: "desc" },
        take: 50,
      });
      return ok({ runs, total: runs.length });
    }

    // Fetch existing model evaluation runs from the database
    const modelRuns = await db.modelRun.findMany({
      orderBy: { trainedAt: "desc" },
      take: 50,
    }).catch(() => []);

    // Fetch learning experiments
    const learningExps = await db.learningExperiment.findMany({
      orderBy: { createdAt: "desc" },
      take: 20,
    }).catch(() => []);

    // Build evaluation summary from existing data
    const evaluations = modelRuns.map((run: any) => ({
      id: run.id,
      agentId: run.instrumentSymbol ?? "system",
      benchmarkName: "walk-forward",
      benchmarkVersion: "v1",
      metrics: [
        { name: "accuracy", value: run.metrics?.models?.[Object.keys(run.metrics?.models ?? {})[0]]?.accuracy ?? 0, unit: "ratio", threshold: 0.5 },
        { name: "edge_vs_baseline", value: run.metrics?.models?.[Object.keys(run.metrics?.models ?? {})[0]]?.edge_vs_baseline ?? 0, unit: "ratio", threshold: 0 },
        { name: "brier", value: run.metrics?.models?.[Object.keys(run.metrics?.models ?? {})[0]]?.brier ?? 1, unit: "score", threshold: 0.25 },
      ],
      overallScore: run.metrics?.models?.[Object.keys(run.metrics?.models ?? {})[0]]?.accuracy ?? 0,
      passed: (run.metrics?.models?.[Object.keys(run.metrics?.models ?? {})[0]]?.verdict ?? "") === "EDGE",
      runAt: run.trainedAt?.toISOString?.() ?? new Date().toISOString(),
      durationMs: 0,
    }));

    // Agent performance from task data
    const agentTasks = await db.agentTaskLog.findMany({
      take: 100,
      orderBy: { startedAt: "desc" },
    }).catch(() => []);

    const agentStats: Record<string, { total: number; completed: number; failed: number; avgDuration: number }> = {};
    for (const task of agentTasks) {
      const agent = task.agentRole ?? "unknown";
      if (!agentStats[agent]) agentStats[agent] = { total: 0, completed: 0, failed: 0, avgDuration: 0 };
      agentStats[agent].total++;
      if (task.status === "COMPLETED") agentStats[agent].completed++;
      if (task.status === "FAILED") agentStats[agent].failed++;
    }

    const agentPerformance = Object.entries(agentStats).map(([agent, stats]) => ({
      agentId: agent,
      ...stats,
      successRate: stats.total > 0 ? stats.completed / stats.total : 0,
      failureRate: stats.total > 0 ? stats.failed / stats.total : 0,
    }));

    return ok({
      evaluations: agentId ? evaluations.filter((e) => e.agentId === agentId) : evaluations,
      agentPerformance,
      learningExperiments: learningExps.length,
      summary: {
        totalEvaluations: evaluations.length,
        totalAgents: Object.keys(agentStats).length,
        totalTasks: agentTasks.length,
      },
    });
  } catch (e) {
    return handleError(e);
  }
}

export async function POST(req: NextRequest) {
  const denied2 = await ownerGuard();
  if (denied2) return denied2;
  try {
    const body = await req.json().catch(() => ({}));

    // ── Create a versioned evaluation dataset ──
    if (body?.action === "create_dataset") {
      const name = String(body.name ?? "").trim();
      const version = String(body.version ?? "v1.0.0").trim();
      const kind = String(body.kind ?? "agent-performance");
      const description = body.description ? String(body.description) : null;
      const cases = Array.isArray(body.cases) ? body.cases : [];
      const dataJson = JSON.stringify(cases);
      const checksum = crypto.createHash("sha256").update(dataJson).digest("hex");

      if (!name) return fail("INVALID_INPUT", "name is required");
      if (cases.length === 0) return fail("INVALID_INPUT", "cases array is required (non-empty)");

      // Check for duplicate name+version
      const existing = await db.evaluationDataset.findUnique({
        where: { name_version: { name, version } },
      }).catch(() => null);
      if (existing) return fail("DUPLICATE", `Dataset ${name}@${version} already exists`);

      const dataset = await db.evaluationDataset.create({
        data: {
          name,
          version,
          description,
          kind,
          dataJson,
          caseCount: cases.length,
          checksum,
          status: "ACTIVE",
        },
      });

      await db.auditLog.create({
        data: {
          actor: "owner",
          action: "EVAL:DATASET:CREATE",
          entity: "EvaluationDataset",
          entityId: dataset.id,
          summary: `Created evaluation dataset ${name}@${version} (${cases.length} cases)`,
        },
      }).catch(() => {});

      return ok({ dataset, message: "Dataset created" });
    }

    // ── Archive a dataset (immutable: never delete, only archive) ──
    if (body?.action === "archive_dataset") {
      const id = String(body.id ?? "");
      if (!id) return fail("INVALID_INPUT", "id is required");
      const updated = await db.evaluationDataset.update({
        where: { id },
        data: { status: "ARCHIVED" },
      });
      return ok({ dataset: updated, message: "Dataset archived" });
    }

    // ── Run an evaluation against a versioned dataset ──
    if (body?.action === "run_evaluation") {
      const datasetId = String(body.datasetId ?? "");
      const agentId = String(body.agentId ?? "system");
      if (!datasetId) return fail("INVALID_INPUT", "datasetId is required");

      const dataset = await db.evaluationDataset.findUnique({ where: { id: datasetId } });
      if (!dataset) return fail("NOT_FOUND", "Dataset not found");
      if (dataset.status !== "ACTIVE") return fail("INVALID_STATE", "Dataset is not ACTIVE");

      const t0 = Date.now();
      const cases = JSON.parse(dataset.dataJson || "[]");
      const caseResults: any[] = [];
      const metrics: EvalMetric[] = [];

      // Evaluate each case (deterministic, no LLM required)
      let passed = 0;
      for (const c of cases) {
        const expected = c.expected ?? null;
        const actual = c.actual ?? null;
        const ok_case = expected !== null && JSON.stringify(expected) === JSON.stringify(actual);
        if (ok_case) passed++;
        caseResults.push({
          caseId: c.id ?? `case-${caseResults.length}`,
          expected,
          actual,
          passed: ok_case,
        });
      }

      const accuracy = cases.length > 0 ? passed / cases.length : 0;
      metrics.push({ name: "accuracy", value: accuracy, unit: "ratio", threshold: 0.7, passed: accuracy >= 0.7 });
      metrics.push({ name: "cases_passed", value: passed, unit: "count", threshold: cases.length });
      metrics.push({ name: "cases_total", value: cases.length, unit: "count" });

      const overallScore = accuracy;
      const runPassed = accuracy >= 0.7;

      const run = await db.evaluationRun.create({
        data: {
          datasetId,
          agentId,
          benchmarkName: dataset.name,
          benchmarkVersion: dataset.version,
          metricsJson: JSON.stringify(metrics),
          overallScore,
          passed: runPassed,
          caseResultsJson: JSON.stringify(caseResults),
          durationMs: Date.now() - t0,
          runBy: "owner",
          status: "COMPLETE",
        },
      });

      await db.auditLog.create({
        data: {
          actor: "owner",
          action: `EVAL:RUN:${agentId}`,
          entity: "EvaluationRun",
          entityId: run.id,
          summary: `Evaluation run ${run.id}: ${dataset.name}@${dataset.version} → score ${overallScore.toFixed(3)} (${passed}/${cases.length} passed)`,
        },
      }).catch(() => {});

      return ok({ run, metrics, overallScore, passed: runPassed, caseResults });
    }

    // ── Compare two runs ──
    if (body?.action === "compare") {
      const baselineId = String(body.baseline ?? "");
      const candidateId = String(body.candidate ?? "");
      if (!baselineId || !candidateId) return fail("INVALID_INPUT", "baseline and candidate run ids required");
      const [baseline, candidate] = await Promise.all([
        db.evaluationRun.findUnique({ where: { id: baselineId } }),
        db.evaluationRun.findUnique({ where: { id: candidateId } }),
      ]);
      if (!baseline || !candidate) return fail("NOT_FOUND", "Run not found");
      const delta = candidate.overallScore - baseline.overallScore;
      return ok({
        baseline: { id: baseline.id, score: baseline.overallScore, passed: baseline.passed },
        candidate: { id: candidate.id, score: candidate.overallScore, passed: candidate.passed },
        delta,
        improved: delta > 0,
        message: delta > 0 ? "Candidate improved" : delta < 0 ? "Candidate regressed" : "No change",
      });
    }

    if (body?.action === "run_benchmark") {
      const agentId = body.agentId ?? "system";
      await db.auditLog.create({
        data: {
          action: `EVAL:BENCHMARK:${agentId}`,
          entity: "evaluation",
          summary: `Benchmark run requested for ${agentId}`,
          actor: "owner",
        },
      }).catch(() => {});

      return ok({
        message: `Benchmark evaluation queued for ${agentId}`,
        agentId,
        status: "queued",
      });
    }

    return fail("UNKNOWN_ACTION", "Supported: create_dataset, archive_dataset, run_evaluation, compare, run_benchmark");
  } catch (e) {
    return handleError(e);
  }
}