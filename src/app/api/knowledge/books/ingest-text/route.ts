import { NextResponse } from "next/server";
import { ownerGuard } from "@/lib/auth";
import { readJson } from "@/lib/api";
import { ingestBookText } from "@/lib/knowledge";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    const body = await readJson(req);
    const bookId = String(body.bookId ?? "");
    const text = String(body.text ?? "");
    if (!bookId || !text) return NextResponse.json({ ok: false, error: "bookId and text required" }, { status: 400 });
    const res = await ingestBookText(bookId, text, { chapters: body.chapters, pages: body.pages });
    const ok = (res as any).ok === true || (res as any).status === "DUPLICATE";
    return NextResponse.json({ ok, data: res });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String((e as Error)?.message ?? e) }, { status: 500 });
  }
}
