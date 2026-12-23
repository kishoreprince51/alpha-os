import { ownerGuard } from "@/lib/auth";
import { db } from "@/lib/db";
import { ok, fail, handleError, readJson } from "@/lib/api";
import { getProvider, llmStatus, testLlm, type Provider } from "@/lib/llm";
import { audit } from "@/lib/audit";
export const runtime = "nodejs"; // Prisma + Python engine require Node APIs

const LLM_PROVIDERS: readonly Provider[] = ["nvidia", "zai", "ollama", "none"];

export async function GET() {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const settings = await db.setting.findMany();
    return ok({
      settings: Object.fromEntries(settings.map((s) => [s.key, s.value])),
      llm: { provider: await getProvider(), ...llmStatus() },
      liveTrading: { enabled: false, note: "LIVE TRADING IS DISABLED IN CODE (v1). Enabling requires the SEBI/broker algo checklist: broker API subscription, app approval, static-IP whitelisting, UCC+Algo-ID tagging, kill switch. See COMPLIANCE_CHECKLIST.md §1.2." },
    });
  } catch (e) {
    return handleError(e);
  }
}

export async function PUT(req: Request) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const body = await readJson(req);
    const patch: Array<{ key: string; value: string }> = [];
    if (body.llm_provider && (LLM_PROVIDERS as readonly string[]).includes(body.llm_provider)) {
      patch.push({ key: "llm_provider", value: body.llm_provider });
    }
    if (body.yahoo_enabled != null) patch.push({ key: "yahoo_enabled", value: body.yahoo_enabled ? "true" : "false" });
    if (Array.isArray(body.watchlist)) patch.push({ key: "watchlist", value: JSON.stringify(body.watchlist.map((s: string) => String(s).toUpperCase())) });
    if (body.llm_max_calls_per_session != null) {
      const n = Number(body.llm_max_calls_per_session);
      if (!Number.isInteger(n) || n < 0 || n > 30) return fail("BAD_REQUEST", "llm_max_calls_per_session must be 0..30");
      patch.push({ key: "llm_max_calls_per_session", value: String(n) });
    }
    if (!patch.length) return fail("BAD_REQUEST", "no valid settings provided");
    for (const p of patch) {
      await db.setting.upsert({ where: { key: p.key }, update: { value: p.value }, create: p });
    }
    await audit("USER", "SETTINGS_UPDATED", "Setting", null,
      `Updated: ${patch.map((p) => p.key).join(", ")}`, Object.fromEntries(patch.map((p) => [p.key, p.value])));
    return ok({ updated: patch.map((p) => p.key) });
  } catch (e) {
    return handleError(e);
  }
}

/** Real LLM connectivity probe. Makes an actual call through the selected
 *  (or the given) provider and reports the honest result — success is never
 *  fabricated and the API key never leaves the server. Does not persist. */
export async function POST(req: Request) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const body = await readJson(req);
    if (body.action !== "test_llm") {
      return fail("UNKNOWN_ACTION", "supported: { action: 'test_llm', llm_provider?: 'nvidia' | 'zai' | 'ollama' | 'none' }");
    }
    let override: Provider | undefined;
    if (typeof body.llm_provider === "string" && (LLM_PROVIDERS as readonly string[]).includes(body.llm_provider)) {
      override = body.llm_provider as Provider;
    }
    const result = await testLlm(override);
    return ok(result);
  } catch (e) {
    return handleError(e);
  }
}
