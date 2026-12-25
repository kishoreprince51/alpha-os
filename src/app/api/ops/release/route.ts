import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { ok, fail, handleError } from "@/lib/api";
import { ownerGuard } from "@/lib/auth";
import fs from "fs";
import path from "path";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    // Read package.json for version
    let appVersion = "unknown";
    try {
      const pkg = JSON.parse(fs.readFileSync(path.resolve("package.json"), "utf-8"));
      appVersion = pkg.version ?? "0.1.0";
    } catch { /* */ }

    // Read Prisma schema version (use migration count)
    let migrationCount = 0;
    try {
      const migrationsDir = path.resolve("prisma/migrations");
      if (fs.existsSync(migrationsDir)) {
        migrationCount = fs.readdirSync(migrationsDir).filter((d) => fs.statSync(path.join(migrationsDir, d)).isDirectory()).length;
      }
    } catch { /* */ }

    // Audit log count for release history
    const auditCount = await db.auditLog.count().catch(() => 0);

    // Model runs for model config version
    const modelRunCount = await db.modelRun.count().catch(() => 0);

    // Agent task logs
    const agentTaskCount = await db.agentTaskLog.count().catch(() => 0);

    // Release history from audit log
    const releaseEntries = await db.auditLog.findMany({
      where: { action: { startsWith: "RELEASE:" } },
      orderBy: { ts: "desc" },
      take: 20,
    }).catch(() => []);

    return ok({
      version: {
        application: appVersion,
        schema: `v${migrationCount} (${migrationCount} migrations)`,
        api: "v1",
        agentConfig: `v${agentTaskCount > 0 ? 1 : 0}`,
        evaluationDataset: "v1",
        modelConfig: `v${modelRunCount > 0 ? 1 : 0}`,
      },
      releaseHistory: releaseEntries.map((e: any) => ({
        id: e.id,
        action: e.action,
        summary: e.summary,
        ts: e.ts?.toISOString?.() ?? new Date().toISOString(),
        actor: e.actor,
      })),
      system: {
        nodeVersion: process.version,
        platform: process.platform,
        arch: process.arch,
        uptime: Math.round(process.uptime()),
      },
      knownIssues: [
        "LLM provider not configured (ZAI_API_KEY needed)",
        "Log rotation not implemented",
        "Cost/resource monitoring partially implemented",
        "Backup scheduling not integrated into scheduler",
      ],
      migrations: {
        count: migrationCount,
        note: "Run 'bun run db:migrate' to apply pending migrations",
      },
    });
  } catch (e) {
    return handleError(e);
  }
}

export async function POST(req: NextRequest) {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    const body = await req.json().catch(() => ({}));

    if (body?.action === "record_release") {
      await db.auditLog.create({
        data: {
          action: "RELEASE:RECORDED",
          entity: "release",
          summary: body.notes ?? `Release ${body.version ?? "unknown"} recorded`,
          detailsJson: JSON.stringify({
            version: body.version,
            notes: body.notes,
            recordedAt: new Date().toISOString(),
          }),
          actor: "owner",
        },
      });
      return ok({ recorded: true, message: "Release recorded" });
    }

    return fail("UNKNOWN_ACTION", "Supported: record_release");
  } catch (e) {
    return handleError(e);
  }
}