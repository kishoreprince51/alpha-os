import { ownerGuard } from "@/lib/auth";
import { db } from "@/lib/db";
import { ok, fail, handleError, readJson } from "@/lib/api";
import { audit } from "@/lib/audit";
import { runEngine } from "@/lib/engine";
import { parseDefinition } from "@/lib/scanner/runner";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Saved scanner definitions (Module A2): list, save, clone, new version,
 * schedule toggle, delete. Additive tables; no existing model changed. */

function rulesetOk(v: unknown): boolean {
  return !!v && typeof v === "object" && Array.isArray((v as any).conditions) && (v as any).conditions.length > 0;
}

function cleanName(v: unknown): string {
  return String(v ?? "").trim().slice(0, 80);
}

export async function GET(req: Request) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const url = new URL(req.url);
    const id = url.searchParams.get("id");
    if (id) {
      const row = await db.scanDefinition.findUnique({ where: { id } });
      if (!row) return fail("SCAN_DEFINITION_NOT_FOUND", id, 404);
      return ok({ definition: parseDefinition(row) });
    }
    const rows = await db.scanDefinition.findMany({ orderBy: { updatedAt: "desc" }, take: 100 });
    let presets: Record<string, any> = {};
    try {
      const p = await runEngine<any>("scan.presets", {}, 15_000);
      presets = p?.presets ?? {};
    } catch { /* presets unavailable — UI still shows saved definitions */ }
    return ok({
      definitions: rows.map(parseDefinition),
      presets,
      note: "Saved definitions are versioned rows (parentId points to the previous version). No definition runs unless you run it or enable its schedule.",
    });
  } catch (e) {
    return handleError(e);
  }
}

export async function POST(req: Request) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const body = await readJson(req);
    const action = String(body.action || "save");

    if (action === "save") {
      const name = cleanName(body.name);
      if (!name) return fail("BAD_REQUEST", "name is required");
      if (!rulesetOk(body.ruleset)) return fail("BAD_RULESET", "ruleset.conditions must be a non-empty array");
      const row = await db.scanDefinition.create({
        data: {
          name,
          description: body.description ? String(body.description).slice(0, 400) : null,
          version: 1,
          conditionsJson: JSON.stringify(body.ruleset),
          universeJson: JSON.stringify(body.universeFilters ?? {}),
          paramsJson: JSON.stringify(body.params ?? {}),
          createdBy: "OWNER",
        },
      });
      await audit("USER", "SCAN_DEFINITION_SAVED", "ScanDefinition", row.id, `saved scanner "${name}" v1`, {});
      return ok({ definition: parseDefinition(row) });
    }

    if (action === "clone") {
      const src = await db.scanDefinition.findUnique({ where: { id: String(body.id ?? "") } });
      if (!src) return fail("SCAN_DEFINITION_NOT_FOUND", String(body.id ?? ""), 404);
      const name = cleanName(body.name) || `${src.name} (copy)`;
      const row = await db.scanDefinition.create({
        data: {
          name,
          description: src.description,
          version: 1,
          parentId: src.id,
          conditionsJson: src.conditionsJson,
          universeJson: src.universeJson,
          paramsJson: src.paramsJson,
          createdBy: "OWNER",
        },
      });
      await audit("USER", "SCAN_DEFINITION_CLONED", "ScanDefinition", row.id, `cloned scanner "${src.name}" → "${name}"`, { from: src.id });
      return ok({ definition: parseDefinition(row) });
    }

    if (action === "newVersion") {
      const src = await db.scanDefinition.findUnique({ where: { id: String(body.id ?? "") } });
      if (!src) return fail("SCAN_DEFINITION_NOT_FOUND", String(body.id ?? ""), 404);
      if (body.ruleset !== undefined && !rulesetOk(body.ruleset)) {
        return fail("BAD_RULESET", "ruleset.conditions must be a non-empty array");
      }
      const row = await db.scanDefinition.create({
        data: {
          name: src.name,
          description: body.description !== undefined ? String(body.description).slice(0, 400) : src.description,
          version: src.version + 1,
          parentId: src.id,
          conditionsJson: JSON.stringify(body.ruleset ?? JSON.parse(src.conditionsJson || "{}")),
          universeJson: JSON.stringify(body.universeFilters ?? JSON.parse(src.universeJson || "{}")),
          paramsJson: JSON.stringify(body.params ?? JSON.parse(src.paramsJson || "{}")),
          createdBy: "OWNER",
        },
      });
      await audit("USER", "SCAN_DEFINITION_VERSIONED", "ScanDefinition", row.id, `saved "${src.name}" v${row.version}`, { parentId: src.id });
      return ok({ definition: parseDefinition(row) });
    }

    if (action === "schedule") {
      const id = String(body.id ?? "");
      const src = await db.scanDefinition.findUnique({ where: { id } });
      if (!src) return fail("SCAN_DEFINITION_NOT_FOUND", id, 404);
      const every = Math.max(5, Math.min(1440, Number(body.scheduleEveryMin ?? src.scheduleEveryMin ?? 60) || 60));
      const row = await db.scanDefinition.update({
        where: { id },
        data: { scheduleEnabled: body.scheduleEnabled === true, scheduleEveryMin: every },
      });
      await audit("USER", "SCAN_DEFINITION_SCHEDULE", "ScanDefinition", id,
        `${row.name}: schedule ${row.scheduleEnabled ? "enabled" : "disabled"} (every ${every} min)`, {});
      return ok({ definition: parseDefinition(row) });
    }

    if (action === "delete") {
      const id = String(body.id ?? "");
      const src = await db.scanDefinition.findUnique({ where: { id } });
      if (!src) return fail("SCAN_DEFINITION_NOT_FOUND", id, 404);
      await db.scanDefinition.delete({ where: { id } });
      await audit("USER", "SCAN_DEFINITION_DELETED", "ScanDefinition", id, `deleted scanner "${src.name}" v${src.version}`, {});
      return ok({ deleted: true, id });
    }

    return fail("UNKNOWN_ACTION", `unsupported action: ${action}`, 400);
  } catch (e) {
    return handleError(e);
  }
}
