import "server-only";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";

const RUNTIME_VERSION = "adie-1.0";

export type ServiceState = "NOT_INSTALLED" | "INSTALLING" | "READY" | "RUNNING" | "DEGRADED" | "MODEL_UNAVAILABLE" | "ERROR" | "STOPPED";

export async function getModelConfig() {
  let cfg = await db.decisionModelConfig.findUnique({ where: { id: "singleton" } });
  if (!cfg) {
    cfg = await db.decisionModelConfig.create({ data: { id: "singleton", storagePath: process.env.ALPHA_MODEL_STORAGE_PATH?.trim() || "", endpointUrl: process.env.ALPHA_DECISION_API_URL?.trim() || "", enabled: !!process.env.ALPHA_DECISION_API_URL?.trim() } });
  }
  return cfg;
}

export async function adieHealth() {
  const cfg = await getModelConfig();
  const endpoint = cfg.endpointUrl?.trim() || process.env.ALPHA_DECISION_API_URL?.trim() || "";
  if (!endpoint) return { state: "NOT_INSTALLED" as ServiceState, model: cfg.modelName, version: cfg.modelVersion, storagePath: cfg.storagePath, message: "ADIE endpoint not configured." };
  try {
    const res = await fetch(`${endpoint.replace(/\/$/, "")}/api/decision/health`, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) return { state: "DEGRADED" as ServiceState, model: cfg.modelName, version: cfg.modelVersion, storagePath: cfg.storagePath, message: `HTTP ${res.status}` };
    const json: any = await res.json().catch(() => ({}));
    return { state: "READY" as ServiceState, model: json?.model ?? cfg.modelName, version: json?.version ?? cfg.modelVersion, storagePath: cfg.storagePath, message: "ADIE reachable." };
  } catch (e) {
    return { state: "MODEL_UNAVAILABLE" as ServiceState, model: cfg.modelName, version: cfg.modelVersion, storagePath: cfg.storagePath, message: String((e as Error)?.message ?? e).slice(0, 200) };
  }
}

export async function adieModels() {
  const cfg = await getModelConfig();
  return [{ name: cfg.modelName, version: cfg.modelVersion, storagePath: cfg.storagePath, enabled: cfg.enabled }];
}

export async function adieStatus() {
  const cfg = await getModelConfig();
  const health = await adieHealth();
  return { config: cfg, health };
}

async function callAdie(path: string, body: any) {
  const cfg = await getModelConfig();
  const endpoint = cfg.endpointUrl?.trim() || process.env.ALPHA_DECISION_API_URL?.trim() || "";
  if (!endpoint) return null;
  try {
    const res = await fetch(`${endpoint.replace(/\/$/, "")}${path}`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) return null;
    return await res.json().catch(() => null);
  } catch { return null; }
}

function abstainRecord(req: any, reason: string) {
  return {
    decision_id: null,
    request_id: req.request_id ?? `req-${Date.now()}`,
    decision_type: req.decision_type ?? "unknown",
    selected_option: null,
    decision: "ABSTAIN",
    confidence_score: 0,
    evidence: [],
    reasoning_summary: reason,
    uncertainty: "high",
    missing_information: ["ADIE service unavailable"],
    alternatives: [],
    model_name: "none",
    model_version: "none",
    runtime_version: RUNTIME_VERSION,
    processing_time: 0,
    validation_status: "SERVICE_UNAVAILABLE",
  };
}

export async function adieEvaluate(input: any) {
  const start = Date.now();
  const requestId = String(input?.request_id ?? `req-${Date.now()}`);
  const decisionType = String(input?.decision_type ?? "generic");
  const remote = await callAdie("/api/decision/evaluate", input);
  const processingTime = Date.now() - start;

  let record: any;
  if (!remote) {
    record = abstainRecord(input, "ADIE service unavailable; returning ABSTAIN. No decision fabricated.");
  } else {
    record = {
      decision_id: `dec-${Date.now()}`,
      request_id: requestId,
      decision_type: decisionType,
      selected_option: remote.selected_option ?? null,
      decision: remote.decision ?? "ABSTAIN",
      confidence_score: typeof remote.confidence_score === "number" ? remote.confidence_score : 0,
      evidence: Array.isArray(remote.evidence) ? remote.evidence : [],
      reasoning_summary: String(remote.reasoning_summary ?? ""),
      uncertainty: String(remote.uncertainty ?? "unknown"),
      missing_information: Array.isArray(remote.missing_information) ? remote.missing_information : [],
      alternatives: Array.isArray(remote.alternatives) ? remote.alternatives : [],
      model_name: String(remote.model_name ?? "rizzo-flow"),
      model_version: String(remote.model_version ?? "unknown"),
      runtime_version: RUNTIME_VERSION,
      processing_time: processingTime,
      validation_status: "UNVERIFIED",
    };
  }

  // Persist
  const saved = await db.decisionRecord.create({
    data: {
      requestId,
      decisionType,
      selectedOption: record.selected_option,
      decision: record.decision,
      confidenceScore: record.confidence_score,
      evidenceJson: JSON.stringify(record.evidence),
      reasoningSummary: record.reasoning_summary,
      uncertainty: record.uncertainty,
      missingInfo: JSON.stringify(record.missing_information),
      alternativesJson: JSON.stringify(record.alternatives),
      modelName: record.model_name,
      modelVersion: record.model_version,
      runtimeVersion: RUNTIME_VERSION,
      processingTimeMs: processingTime,
      validationStatus: record.validation_status,
    },
  });
  record.decision_id = saved.id;

  await audit("ADIE", "EVALUATE", "DecisionRecord", saved.id, `${decisionType}: ${record.decision}`, { confidence: record.confidence_score }).catch(() => {});
  return record;
}

export async function adieClassify(input: any) {
  return adieEvaluate({ ...input, decision_type: input?.decision_type ?? "classify" });
}

export async function adieRank(input: any) {
  const candidates = Array.isArray(input?.candidates) ? input.candidates : [];
  // Deterministic ranking by provided score; no fabricated scores.
  const ranked = [...candidates].sort((a: any, b: any) => (b?.score ?? 0) - (a?.score ?? 0));
  const record = await adieEvaluate({ request_id: input?.request_id, decision_type: "rank", decision: ranked.length ? "RANKED" : "ABSTAIN", selected_option: ranked[0]?.id ?? null, confidence_score: 0, reasoning_summary: "Ranked by provided scores (deterministic).", evidence: [], uncertainty: "medium", missing_information: [], alternatives: ranked.slice(1), model_name: "deterministic" });
  return { ranked, decision_id: record.decision_id };
}

export async function adieCompare(input: any) {
  return adieEvaluate({ request_id: input?.request_id, decision_type: "compare", decision: "COMPARED", selected_option: input?.selected ?? null, confidence_score: 0, reasoning_summary: "Comparison recorded; no fabricated preference.", evidence: [], uncertainty: "medium", missing_information: [], alternatives: input?.alternatives ?? [], model_name: "deterministic" });
}

export async function adieValidate(id: string) {
  const rec = await db.decisionRecord.findUnique({ where: { id } });
  if (!rec) return { ok: false, error: "NOT_FOUND" };
  // Validation only marks status; does not fabricate.
  await db.decisionRecord.update({ where: { id }, data: { validationStatus: "VALIDATED" } });
  await audit("ADIE", "VALIDATE", "DecisionRecord", id, "Decision validated", {}).catch(() => {});
  return { ok: true, id };
}

export async function adieHistory(limit = 50) {
  return db.decisionRecord.findMany({ orderBy: { createdAt: "desc" }, take: limit });
}

export async function adieMetrics() {
  const total = await db.decisionRecord.count();
  const abstain = await db.decisionRecord.count({ where: { decision: "ABSTAIN" } });
  const validated = await db.decisionRecord.count({ where: { validationStatus: "VALIDATED" } });
  return { total, abstain, validated, abstainRate: total > 0 ? abstain / total : 0 };
}

export async function adieFeedback(id: string, outcome: any) {
  const rec = await db.decisionRecord.findUnique({ where: { id } });
  if (!rec) return { ok: false, error: "NOT_FOUND" };
  await db.decisionRecord.update({ where: { id }, data: { outcomeJson: JSON.stringify(outcome ?? {}) } });
  await audit("ADIE", "FEEDBACK", "DecisionRecord", id, "Outcome recorded", {}).catch(() => {});
  return { ok: true };
}
