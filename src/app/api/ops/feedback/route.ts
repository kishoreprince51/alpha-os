import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { ok, fail, handleError } from "@/lib/api";
import { ownerGuard } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type FeedbackStatus = "NEW" | "TRIAGED" | "ACCEPTED" | "IN_PROGRESS" | "BLOCKED" | "RESOLVED" | "REJECTED" | "VERIFIED";
type FeedbackCategory = "BUG" | "FEATURE" | "AI_OUTPUT" | "FINANCIAL" | "WORKFLOW" | "PERFORMANCE" | "OTHER";
type FeedbackPriority = "CRITICAL" | "HIGH" | "MEDIUM" | "LOW";

interface FeedbackItem {
  id: string;
  title: string;
  description: string;
  category: FeedbackCategory;
  priority: FeedbackPriority;
  status: FeedbackStatus;
  submittedBy: string;
  createdAt: string;
  updatedAt: string;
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

    const entries = await db.auditLog.findMany({
      where: { action: { startsWith: "FEEDBACK:" } },
      orderBy: { ts: "desc" },
      take: limit,
    }).catch(() => []);

    const items: FeedbackItem[] = entries.map((e: any) => {
      let parsed: any = {};
      try { parsed = JSON.parse(e.detailsJson ?? "{}"); } catch { /* */ }
      return {
        id: e.id,
        title: parsed.title ?? e.summary ?? "Feedback",
        description: parsed.description ?? e.summary ?? "",
        category: parsed.category ?? "OTHER",
        priority: parsed.priority ?? "MEDIUM",
        status: parsed.status ?? "NEW",
        submittedBy: e.actor ?? "unknown",
        createdAt: e.ts?.toISOString?.() ?? new Date().toISOString(),
        updatedAt: e.ts?.toISOString?.() ?? new Date().toISOString(),
        resolution: parsed.resolution,
      };
    });

    const filtered = items.filter((item) => {
      if (status !== "all" && item.status !== status) return false;
      if (category !== "all" && item.category !== category) return false;
      return true;
    });

    return ok({
      items: filtered,
      total: filtered.length,
      summary: {
        new: filtered.filter((i) => i.status === "NEW").length,
        inProgress: filtered.filter((i) => i.status === "IN_PROGRESS").length,
        resolved: filtered.filter((i) => i.status === "RESOLVED" || i.status === "VERIFIED").length,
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

    if (body?.action === "submit") {
      await db.auditLog.create({
        data: {
          action: `FEEDBACK:${body.category ?? "OTHER"}:${body.priority ?? "MEDIUM"}`,
          entity: "feedback",
          summary: body.title ?? "Feedback submitted",
          detailsJson: JSON.stringify({
            title: body.title ?? "Feedback",
            description: body.description ?? "",
            category: body.category ?? "OTHER",
            priority: body.priority ?? "MEDIUM",
            status: "NEW",
          }),
          actor: body.submittedBy ?? "owner",
        },
      });
      return ok({ created: true, message: "Feedback submitted" });
    }

    if (body?.action === "update_status") {
      // Log status change as new audit entry
      await db.auditLog.create({
        data: {
          action: `FEEDBACK:STATUS_UPDATE:${body.status ?? "TRIAGED"}`,
          entity: "feedback",
          summary: `Feedback ${body.id} status updated to ${body.status}`,
          detailsJson: JSON.stringify({
            id: body.id,
            status: body.status ?? "TRIAGED",
            resolution: body.resolution,
            updatedAt: new Date().toISOString(),
          }),
          actor: "owner",
        },
      });
      return ok({ updated: true, message: `Feedback status updated to ${body.status}` });
    }

    return fail("UNKNOWN_ACTION", "Supported: submit, update_status");
  } catch (e) {
    return handleError(e);
  }
}