import { NextResponse } from "next/server";
import { z } from "zod";
import { requireOwner, parseStrictJson } from "@/lib/api";
import { listSuggestions, createSuggestion, generateSuggestions } from "@/lib/suggestions/engine";

const createSchema = z.object({
  title: z.string().trim().min(1).max(200),
  category: z.string().trim().max(60).optional(),
  problem: z.string().max(4000).optional(),
  evidence: z.record(z.string(), z.unknown()).optional(),
  why: z.string().max(4000).optional(),
  expectedBenefit: z.string().max(4000).optional(),
  risks: z.string().max(4000).optional(),
  complexity: z.enum(["LOW", "MEDIUM", "HIGH"]).optional(),
  resourceCost: z.enum(["LOW", "MEDIUM", "HIGH"]).optional(),
  dependencies: z.array(z.unknown()).max(50).optional(),
  validationCriteria: z.string().max(4000).optional(),
  confidence: z.number().min(0).max(1).optional(),
  nextAction: z.string().max(4000).optional(),
  approval: z.literal("OWNER").optional(),
  source: z.string().trim().max(120).optional(),
}).strict();

const bodySchema = z.union([
  z.object({ action: z.literal("generate") }).strict(),
  createSchema,
]);

export async function GET(req: Request) {
  const denied = await requireOwner();
  if (denied) return denied;
  const url = new URL(req.url);
  const status = url.searchParams.get("status") ?? undefined;
  const category = url.searchParams.get("category") ?? undefined;
  const suggestions = await listSuggestions({ status, category });
  return NextResponse.json({ suggestions });
}

export async function POST(req: Request) {
  const denied = await requireOwner();
  if (denied) return denied;
  const parsed = await parseStrictJson(req, bodySchema);
  if (!parsed.ok) return parsed.response;
  const data = parsed.data;
  if ("action" in data && data.action === "generate") {
    const created = await generateSuggestions();
    return NextResponse.json({ created: created.length, suggestions: created });
  }
  const res = await createSuggestion(data);
  return NextResponse.json(res);
}
