import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { ok, fail, handleError } from "@/lib/api";
import { ownerGuard } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const EXPORTABLE_ENTITIES = [
  "trades",
  "ledger",
  "positions",
  "strategies",
  "scanner_definitions",
  "backtest_runs",
  "research_reports",
  "knowledge_documents",
  "audit_log",
  "watchlist",
  "agent_tasks",
];

export async function GET(req: NextRequest) {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    const url = new URL(req.url);
    const entity = url.searchParams.get("entity") ?? "trades";
    const format = url.searchParams.get("format") ?? "json";

    if (!EXPORTABLE_ENTITIES.includes(entity)) {
      return fail("INVALID_ENTITY", `Supported entities: ${EXPORTABLE_ENTITIES.join(", ")}`);
    }

    let data: any[] = [];
    switch (entity) {
      case "trades":
        data = await db.paperTrade.findMany({ orderBy: { exitAt: "desc" }, take: 10000 }).catch(() => []);
        break;
      case "ledger":
        data = await db.capitalLedgerEntry.findMany({ orderBy: { createdAt: "desc" }, take: 10000 }).catch(() => []);
        break;
      case "positions":
        data = await db.paperPosition.findMany().catch(() => []);
        break;
      case "strategies":
        data = await db.strategyRecord.findMany().catch(() => []);
        break;
      case "scanner_definitions":
        data = await db.scanDefinition.findMany().catch(() => []);
        break;
      case "backtest_runs":
        data = await db.backtestRun.findMany({ orderBy: { createdAt: "desc" }, take: 1000 }).catch(() => []);
        break;
      case "research_reports":
        data = await db.marketReport.findMany({ orderBy: { generatedAt: "desc" }, take: 1000 }).catch(() => []);
        break;
      case "knowledge_documents":
        data = await db.knowledgeDocument.findMany().catch(() => []);
        break;
      case "audit_log":
        data = await db.auditLog.findMany({ orderBy: { ts: "desc" }, take: 10000 }).catch(() => []);
        break;
      case "watchlist":
        data = await db.scanDefinition.findMany().catch(() => []);
        break;
      case "agent_tasks":
        data = await db.agentTaskLog.findMany({ orderBy: { startedAt: "desc" }, take: 10000 }).catch(() => []);
        break;
    }

    const manifest = {
      schemaVersion: "1.0",
      entity,
      format,
      exportedAt: new Date().toISOString(),
      recordCount: data.length,
      checksum: simpleChecksum(JSON.stringify(data)),
    };

    if (format === "csv") {
      const csv = convertToCSV(data);
      return new Response(csv, {
        headers: {
          "Content-Type": "text/csv",
          "Content-Disposition": `attachment; filename="${entity}_export.csv"`,
          "X-Manifest": JSON.stringify(manifest),
        },
      });
    }

    return ok({ manifest, data });
  } catch (e) {
    return handleError(e);
  }
}

export async function POST(req: NextRequest) {
  const denied2 = await ownerGuard();
  if (denied2) return denied2;
  try {
    const body = await req.json().catch(() => ({}));

    if (body?.action === "validate_import") {
      // Validate import data without writing
      const records = Array.isArray(body.records) ? body.records : [];
      const entity = body.entity ?? "trades";

      if (!EXPORTABLE_ENTITIES.includes(entity)) {
        return fail("INVALID_ENTITY", `Supported: ${EXPORTABLE_ENTITIES.join(", ")}`);
      }

      const validation = {
        entity,
        recordCount: records.length,
        valid: records.length > 0,
        duplicates: 0,
        errors: [] as string[],
        schemaVersion: body.schemaVersion ?? "unknown",
      };

      // Basic validation
      if (records.length === 0) {
        validation.errors.push("No records provided");
        validation.valid = false;
      }

      // Check for duplicate IDs
      const ids = records.map((r: any) => r.id).filter(Boolean);
      const uniqueIds = new Set(ids);
      validation.duplicates = ids.length - uniqueIds.size;
      if (validation.duplicates > 0) {
        validation.errors.push(`${validation.duplicates} duplicate ID(s) detected`);
      }

      return ok({ validation, message: "Import validation complete (dry run — no data written)" });
    }

    return fail("UNKNOWN_ACTION", "Supported: validate_import");
  } catch (e) {
    return handleError(e);
  }
}

function simpleChecksum(str: string): string {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = ((hash << 5) - hash + char) | 0;
  }
  return Math.abs(hash).toString(16);
}

function convertToCSV(data: any[]): string {
  if (data.length === 0) return "";
  const keys = Object.keys(data[0]);
  const header = keys.join(",");
  const rows = data.map((row) =>
    keys
      .map((key) => {
        const val = row[key];
        if (val === null || val === undefined) return "";
        const str = String(val);
        // Prevent formula injection
        if (str.startsWith("=") || str.startsWith("+") || str.startsWith("-") || str.startsWith("@")) {
          return `"'${str}"`;
        }
        if (str.includes(",") || str.includes('"') || str.includes("\n")) {
          return `"${str.replace(/"/g, '""')}"`;
        }
        return str;
      })
      .join(",")
  );
  return [header, ...rows].join("\n");
}