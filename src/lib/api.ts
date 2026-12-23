import { NextResponse } from "next/server";
import type { ZodType } from "zod";
import { z } from "zod";
import { EngineError } from "@/lib/engine";
import { ownerGuard } from "@/lib/auth";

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

/**
 * Defense-in-depth route-level authorization. The edge proxy already gates API
 * routes when AUTH_SESSION_SECRET is configured; this re-checks the database
 * session in the handler so a route is never unprotected if the proxy stands down.
 */
export async function requireOwner(): Promise<NextResponse | null> {
  return ownerGuard();
}

/** Bound the size of free-form JSON research payloads. */
export const boundedJsonObject = z
  .record(z.string(), z.unknown())
  .refine((v) => {
    try {
      return JSON.stringify(v).length <= 65_536;
    } catch {
      return false;
    }
  }, "payload exceeds 64KB limit");

/** Parse a request body with a strict zod schema. Unknown keys are rejected. */
export async function parseStrictJson<T>(
  req: Request,
  schema: ZodType<T>,
): Promise<{ ok: true; data: T } | { ok: false; response: NextResponse }> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return { ok: false, response: fail("BAD_REQUEST", "Body must be valid JSON", 400) };
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const where = issue?.path?.length ? `${issue.path.join(".")}: ` : "";
    return { ok: false, response: fail("BAD_REQUEST", `${where}${issue?.message ?? "Invalid request body"}`, 400) };
  }
  return { ok: true, data: parsed.data };
}
