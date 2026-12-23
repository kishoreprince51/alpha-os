import { NextResponse } from "next/server";
import { EngineError } from "@/lib/engine";

export function ok<T>(data: T, init?: ResponseInit) {
  return NextResponse.json({ ok: true, data }, init);
}

export function fail(error: string, detail = "", status = 400, extra?: Record<string, unknown>) {
  return NextResponse.json({ ok: false, error, detail, ...(extra ?? {}) }, { status });
}

export function handleError(e: unknown) {
  if (e instanceof EngineError) {
    const status = e.code === "INSUFFICIENT_DATA" ? 422 : e.code === "DATA_SOURCE_UNAVAILABLE" ? 503 : 400;
    return fail(e.code, e.detail, status);
  }
  const msg = e instanceof Error ? e.message : String(e);
  if (msg.startsWith("INSTRUMENT_NOT_FOUND")) return fail("INSTRUMENT_NOT_FOUND", msg, 404);
  if (msg.startsWith("INSUFFICIENT_DATA")) return fail("INSUFFICIENT_DATA", msg, 422);
  if (msg.startsWith("WORKFLOW_")) return fail(msg.slice(0, 60), "durable workflow did not complete — see Workflows for the audit trail", 500);
  console.error("[api] unexpected error:", msg);
  return fail("INTERNAL_ERROR", msg.slice(0, 300), 500);
}

export async function readJson(req: Request): Promise<Record<string, any>> {
  try {
    return (await req.json()) ?? {};
  } catch {
    return {};
  }
}
