import { NextResponse } from "next/server";
import { ownerGuard } from "@/lib/auth";
import { readJson } from "@/lib/api";
import { listBooks, registerBook, updateBookStatus, seedBookCatalog, bookCatalogStats } from "@/lib/knowledge";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    await seedBookCatalog();
    const url = new URL(req.url);
    const category = url.searchParams.get("category") ?? undefined;
    const status = url.searchParams.get("status") ?? undefined;
    const books = await listBooks({ category, status });
    const stats = await bookCatalogStats();
    return NextResponse.json({ ok: true, data: { books, stats, count: books.length } });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String((e as Error)?.message ?? e) }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    const body = await readJson(req);
    const action = String(body.action ?? "register");
    if (action === "update" && body.id) {
      const res = await updateBookStatus(String(body.id), body);
      return NextResponse.json({ ok: res.ok, data: res });
    }
    if (action === "seed") {
      const res = await seedBookCatalog();
      return NextResponse.json({ ok: true, data: res });
    }
    const res = await registerBook(body);
    return NextResponse.json({ ok: res.ok, data: res });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String((e as Error)?.message ?? e) }, { status: 500 });
  }
}
