/**
 * Decision-intelligence provider abstraction for the Chief Trading Agent.
 *
 * Providers:
 *  - local-deterministic (default, always available): deterministic rationale.
 *  - alpha-llm: existing Alpha OS LLM provider phrases the explanation only.
 *  - adie: Alpha Decision Intelligence Engine (local, optional). Uses the
 *    locally hosted Rizzo Flow model through ADIE. Never mandatory.
 *
 * No provider can change computed numbers, candidates, risk verdicts or
 * place orders. Provider text is labelled "provider assessment".
 */
import "server-only";

export type ChiefProviderName = "local-deterministic" | "alpha-llm" | "adie";

export interface ProviderResult {
  used: string;
  fallbackUsed: boolean;
  adieConfigured: boolean;
  providers: Array<Record<string, unknown>>;
  assessment: string | null;
  providerGenerated: boolean;
  note: string;
}

export interface ProviderInput {
  question: string;
  symbol: string;
  action: string;
  explanation: string;
  selectedCandidateId: string | null;
  candidatesSummary: string;
  riskVerdict: string;
  capitalSummary: string;
  evidenceSummary: string;
}

export function adieConfigured(): boolean {
  return !!(process.env.ALPHA_DECISION_API_URL?.trim());
}

export function providerStatus() {
  return {
    default: "local-deterministic",
    providers: [
      { name: "local-deterministic", available: true, kind: "local", note: "Always available. Deterministic rationale grounded in computed fields." },
      { name: "alpha-llm", available: true, kind: "existing", note: "Uses the existing Alpha OS LLM configuration. Phrases explanations only; may be unavailable if no LLM provider is configured." },
      { name: "adie", available: adieConfigured(), kind: "local-decision-engine", configured: adieConfigured(), note: adieConfigured()
        ? "ADIE endpoint configured; availability confirmed only by a successful live call."
        : "Not configured. Start ADIE locally to enable. Local decision workflow remains fully functional without it." },
    ],
    rule: "Providers never compute financial arithmetic, never change candidate scores/risk verdicts and can never place orders.",
  };
}

function localAssessment(input: ProviderInput): string {
  return [
    `Decision: ${input.action} on ${input.symbol}${input.selectedCandidateId ? ` (candidate ${input.selectedCandidateId})` : ""}.`,
    input.explanation,
    `Independent risk verdict: ${input.riskVerdict}.`,
    `Capital: ${input.capitalSummary}.`,
    "Assessment source: local deterministic rule engine (no external AI provider was used).",
  ].join(" ");
}

async function tryAlphaLlm(input: ProviderInput): Promise<string | null> {
  try {
    const { llmJson } = await import("@/lib/llm");
    const res = await llmJson<{ assessment?: string }>(
      { budgetLeft: 1, callsUsed: 0 },
      "You are the Chief Trading Agent of Alpha OS. Rephrase the supplied deterministic decision in 2-4 clear sentences. You MUST NOT change the action, numbers, candidates, risk verdict or capital figures. Do not add new facts. Never invent prices, strikes or probabilities.",
      `DECISION DATA (authoritative, do not modify):\n${JSON.stringify({
        question: input.question, symbol: input.symbol, action: input.action,
        selectedCandidateId: input.selectedCandidateId, explanation: input.explanation,
        candidates: input.candidatesSummary, riskVerdict: input.riskVerdict,
        capital: input.capitalSummary, evidence: input.evidenceSummary,
      })}\n\nRespond as JSON: {"assessment": str}`,
    );
    const text = res?.assessment;
    if (typeof text === "string" && text.trim().length > 10) return text.trim().slice(0, 1200);
    return null;
  } catch {
    return null;
  }
}

async function tryAdie(input: ProviderInput): Promise<{ ok: true; text: string } | { ok: false; reason: string }> {
  const url = process.env.ALPHA_DECISION_API_URL?.trim();
  if (!url) return { ok: false, reason: "ADIE_NOT_CONFIGURED" };
  try {
    const res = await fetch(`${url.replace(/\/$/, "")}/api/decision/evaluate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        decision_type: "strategy_assessment",
        question: input.question,
        context: {
          symbol: input.symbol, action: input.action, selectedCandidateId: input.selectedCandidateId,
          explanation: input.explanation, candidates: input.candidatesSummary,
          riskVerdict: input.riskVerdict, capital: input.capitalSummary, evidence: input.evidenceSummary,
        },
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return { ok: false, reason: `HTTP_${res.status}` };
    const json: any = await res.json().catch(() => null);
    const text = json?.reasoning_summary ?? json?.assessment ?? json?.answer ?? json?.content;
    if (typeof text !== "string" || text.trim().length < 5) return { ok: false, reason: "EMPTY_RESPONSE" };
    return { ok: true, text: text.trim().slice(0, 1200) };
  } catch (e) {
    return { ok: false, reason: `REQUEST_FAILED: ${(e as Error).name}` };
  }
}

export async function runProvider(requestedInput: string | undefined, input: ProviderInput): Promise<ProviderResult> {
  const requested = (requestedInput || "local-deterministic").toLowerCase();
  const providers: Array<Record<string, unknown>> = [];
  const localText = localAssessment(input);
  providers.push({ name: "local-deterministic", available: true, used: false });
  providers.push({ name: "alpha-llm", available: true, used: false });
  providers.push({ name: "adie", available: adieConfigured(), used: false });

  const finish = (used: string, fallbackUsed: boolean, assessment: string | null, providerGenerated: boolean, note: string): ProviderResult => {
    for (const p of providers) if (p.name === used) p.used = true;
    return { used, fallbackUsed, adieConfigured: adieConfigured(), providers, assessment, providerGenerated, note };
  };

  if (requested === "adie") {
    if (!adieConfigured()) {
      return finish("local-deterministic", true, localText, false, "ADIE is not configured (ALPHA_DECISION_API_URL missing). Fell back to local-deterministic decision workflow.");
    }
    const r = await tryAdie(input);
    if (r.ok) return finish("adie", false, `Provider assessment (ADIE): ${r.text}`, true, "ADIE responded to a live request. All numbers, scores and risk verdicts remain locally computed and unchanged.");
    return finish("local-deterministic", true, localText, false, `ADIE call failed (${r.reason}). Fell back to local-deterministic decision workflow.`);
  }

  if (requested === "alpha-llm") {
    const text = await tryAlphaLlm(input);
    if (text) return finish("alpha-llm", false, `Provider assessment (${await import("@/lib/llm").then((m) => m.getProvider()).catch(() => "llm")}): ${text}`, true, "Existing Alpha OS LLM provider phrased the explanation. All numbers, scores and risk verdicts remain locally computed and unchanged.");
    return finish("local-deterministic", true, localText, false, "Alpha OS LLM provider was unavailable. Fell back to local-deterministic decision workflow.");
  }

  if (requested !== "local-deterministic") {
    return finish("local-deterministic", true, localText, false, `Unknown provider '${requestedInput}'. Fell back to local-deterministic decision workflow.`);
  }
  return finish("local-deterministic", false, localText, false, "Local deterministic decision workflow used (no external provider).");
}
