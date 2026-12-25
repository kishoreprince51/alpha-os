import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { ok, fail, handleError } from "@/lib/api";
import { ownerGuard } from "@/lib/auth";
import fs from "fs";
import path from "path";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface ResourceMetric {
  name: string;
  value: number | string;
  unit: string;
  status: "OK" | "WARN" | "CRITICAL" | "UNKNOWN";
  threshold?: number;
}

export async function GET() {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    const metrics: ResourceMetric[] = [];

    // CPU and memory (Node.js process)
    const memUsage = process.memoryUsage();
    metrics.push({
      name: "Heap used",
      value: Math.round(memUsage.heapUsed / 1024 / 1024),
      unit: "MB",
      status: memUsage.heapUsed / memUsage.heapTotal > 0.9 ? "WARN" : "OK",
      threshold: Math.round(memUsage.heapTotal / 1024 / 1024),
    });
    metrics.push({
      name: "Heap total",
      value: Math.round(memUsage.heapTotal / 1024 / 1024),
      unit: "MB",
      status: "OK",
    });
    metrics.push({
      name: "RSS (resident set size)",
      value: Math.round(memUsage.rss / 1024 / 1024),
      unit: "MB",
      status: "OK",
    });

    // Database size
    try {
      const dbPath = process.env.DATABASE_URL?.replace("file:", "") ?? "db/alpha.db";
      const resolvedPath = path.resolve(dbPath);
      if (fs.existsSync(resolvedPath)) {
        const stat = fs.statSync(resolvedPath);
        metrics.push({
          name: "Database file size",
          value: Math.round(stat.size / 1024 / 1024 * 100) / 100,
          unit: "MB",
          status: stat.size > 500 * 1024 * 1024 ? "WARN" : "OK",
          threshold: 500,
        });
      }
    } catch (e: any) {
      metrics.push({ name: "Database file size", value: "unknown", unit: "MB", status: "UNKNOWN" });
    }

    // Database record counts
    try {
      const counts = {
        paperTrades: await db.paperTrade.count(),
        auditLogs: await db.auditLog.count(),
        knowledgeChunks: await db.knowledgeChunk.count().catch(() => 0),
        priceBars: await db.priceBar.count(),
        agentTasks: await db.agentTaskLog.count(),
      };
      for (const [name, count] of Object.entries(counts)) {
        metrics.push({ name: `DB records: ${name}`, value: count, unit: "rows", status: "OK" });
      }
    } catch (e: any) {
      metrics.push({ name: "DB record counts", value: "error", unit: "rows", status: "UNKNOWN" });
    }

    // Log storage (check .next or logs dir)
    try {
      const logDir = path.resolve("logs");
      if (fs.existsSync(logDir)) {
        const files = fs.readdirSync(logDir);
        let totalSize = 0;
        for (const f of files) {
          try { totalSize += fs.statSync(path.join(logDir, f)).size; } catch { /* */ }
        }
        metrics.push({
          name: "Log storage",
          value: Math.round(totalSize / 1024 / 1024 * 100) / 100,
          unit: "MB",
          status: totalSize > 100 * 1024 * 1024 ? "WARN" : "OK",
        });
      } else {
        metrics.push({ name: "Log storage", value: 0, unit: "MB", status: "OK" });
      }
    } catch {
      metrics.push({ name: "Log storage", value: "unknown", unit: "MB", status: "UNKNOWN" });
    }

    // AI cost (unknown — local Ollama, no paid API)
    metrics.push({
      name: "AI provider cost",
      value: "unknown (local Ollama, no paid API configured)",
      unit: "USD",
      status: "OK",
    });

    // External API usage
    metrics.push({
      name: "External API cost",
      value: "unknown (free sources only: Yahoo, NSE)",
      unit: "USD",
      status: "OK",
    });

    // Uptime
    metrics.push({
      name: "Process uptime",
      value: Math.round(process.uptime()),
      unit: "seconds",
      status: "OK",
    });

    const warnCount = metrics.filter((m) => m.status === "WARN").length;
    const criticalCount = metrics.filter((m) => m.status === "CRITICAL").length;

    return ok({
      checkedAt: new Date().toISOString(),
      summary: `${metrics.length} metrics: ${warnCount} warnings, ${criticalCount} critical`,
      overallStatus: criticalCount > 0 ? "CRITICAL" : warnCount > 0 ? "WARN" : "OK",
      metrics,
      costPolicy: {
        mandatoryPaidAI: false,
        mandatoryPaidMarketData: false,
        localAI: true,
        note: "Alpha OS maintains ₹0 mandatory cost objective. Unknown costs reported as unknown, not zero.",
      },
    });
  } catch (e) {
    return handleError(e);
  }
}