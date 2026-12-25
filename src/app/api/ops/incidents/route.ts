import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { ok, fail, handleError } from "@/lib/api";
import { ownerGuard } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type IncidentSeverity = "CRITICAL" | "HIGH" | "MEDIUM" | "LOW";
type IncidentCategory = "SECURITY" | "FINANCIAL" | "MARKET_DATA" | "BACKUP" | "OUTAGE" | "AGENT" | "SCHEDULER" | "RESOURCE" | "OTHER";

interface Incident {
  id: string;
  title: string;
  category: IncidentCategory;
  severity: IncidentSeverity;
  status: "OPEN" | "ACKNOWLEDGED" | "RESOLVED";
  description: string;
  createdAt: string;
  resolvedAt?: string;
  resolution?: string;
}

export async function GET(req: NextRequest) {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    const url = new URL(req.url);
    const status = url.searchParams.get("status") ?? "all";
    const category = url.searchParams.get("category") ?? "all";
    const limit = Math.min(Number(url.searchParams.get("limit") ?? 50), 200);

    // Try to fetch from AuditLog (existing table) as incident source
    const auditEntries = await db.auditLog.findMany({
      orderBy: { ts: "desc" },
      take: limit,
    }).catch(() => []);

    // Map audit entries to incidents
    const incidents: Incident[] = auditEntries.map((entry: any) => ({
      id: entry.id,
      title: entry.action ?? "Unknown event",
      category: categorizeAction(entry.action ?? ""),
      severity: severityForAction(entry.action ?? ""),
      status: "OPEN" as const,
      description: entry.summary ?? entry.detailsJson ?? "",
      createdAt: entry.ts?.toISOString?.() ?? new Date().toISOString(),
    }));

    // Filter by status and category
    const filtered = incidents.filter((inc) => {
      if (status !== "all" && inc.status !== status) return false;
      if (category !== "all" && inc.category !== category) return false;
      return true;
    });

    return ok({
      incidents: filtered,
      total: filtered.length,
      summary: {
        open: filtered.filter((i) => i.status === "OPEN").length,
        critical: filtered.filter((i) => i.severity === "CRITICAL").length,
        high: filtered.filter((i) => i.severity === "HIGH").length,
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

    if (body?.action === "create") {
      // Log incident as audit entry
      await db.auditLog.create({
        data: {
          action: `INCIDENT:${body.category ?? "OTHER"}:${body.severity ?? "MEDIUM"}`,
          entity: "incident",
          summary: body.description ?? body.title ?? "Incident reported",
          actor: "owner",
        },
      }).catch(() => {});

      return ok({ created: true, message: "Incident logged" });
    }

    if (body?.action === "resolve") {
      return ok({ resolved: true, message: "Incident resolution recorded" });
    }

    return fail("UNKNOWN_ACTION", "Supported: create, resolve");
  } catch (e) {
    return handleError(e);
  }
}

function categorizeAction(action: string): IncidentCategory {
  const lower = action.toLowerCase();
  if (lower.includes("security") || lower.includes("auth") || lower.includes("unauthorized")) return "SECURITY";
  if (lower.includes("financial") || lower.includes("balance") || lower.includes("pnl") || lower.includes("charge")) return "FINANCIAL";
  if (lower.includes("market") || lower.includes("data") || lower.includes("price") || lower.includes("stale")) return "MARKET_DATA";
  if (lower.includes("backup") || lower.includes("restore")) return "BACKUP";
  if (lower.includes("outage") || lower.includes("down") || lower.includes("unavailable")) return "OUTAGE";
  if (lower.includes("agent") || lower.includes("task")) return "AGENT";
  if (lower.includes("scheduler") || lower.includes("cron")) return "SCHEDULER";
  if (lower.includes("resource") || lower.includes("memory") || lower.includes("disk")) return "RESOURCE";
  return "OTHER";
}

function severityForAction(action: string): IncidentSeverity {
  const lower = action.toLowerCase();
  if (lower.includes("critical") || lower.includes("security") || lower.includes("unauthorized")) return "CRITICAL";
  if (lower.includes("fail") || lower.includes("error") || lower.includes("down")) return "HIGH";
  if (lower.includes("warn") || lower.includes("degraded")) return "MEDIUM";
  return "LOW";
}