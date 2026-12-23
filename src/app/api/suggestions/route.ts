import { NextResponse } from "next/server";
import { listSuggestions, createSuggestion, generateSuggestions } from "@/lib/suggestions/engine";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const status = url.searchParams.get("status") ?? undefined;
  const category = url.searchParams.get("category") ?? undefined;
  const suggestions = await listSuggestions({ status, category });
  return NextResponse.json({ suggestions });
}

export async function POST(req: Request) {
  let body: any = {};
  try { body = await req.json(); } catch { body = {}; }
  if (body?.action === "generate") {
    const created = await generateSuggestions();
    return NextResponse.json({ created: created.length, suggestions: created });
  }
  const res = await createSuggestion(body ?? {});
  return NextResponse.json(res);
}
