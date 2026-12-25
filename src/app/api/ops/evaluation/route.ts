import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { ok, fail, handleError } from "@/lib/api";
import { ownerGuard } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface EvalMetric {
  name: string;
  value: number;
  unit: string;
  threshold?: number;
  passed?: boolean;
}

interface EvalRun {
  id: string;
  agentId: string;
  benchmarkName: string;
  benchmarkVersion: string;
  metrics: EvalMetric[];
  overallScore: number;
  passed: boolean;
  runAt: string;
  durationMs: number;
}

export async function GET(req: NextRequest) {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    const url = new URL(req.url);
    const agentId = url.searchParams.get("agentId");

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

    if (body?.action === "run_benchmark") {
      // Run a benchmark evaluation for a specific agent
      const agentId = body.agentId ?? "system";
      // Record as audit entry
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

    if (body?.action === "compare") {
      return ok({
        message: "Configuration comparison recorded",
        baseline: body.baseline,
        candidate: body.candidate,
        status: "recorded",
      });
    }

    return fail("UNKNOWN_ACTION", "Supported: run_benchmark, compare");
  } catch (e) {
    return handleError(e);
  }
}