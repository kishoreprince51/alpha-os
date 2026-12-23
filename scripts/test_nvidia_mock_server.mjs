/**
 * Mock NVIDIA NIM endpoint for local integration testing of the Alpha OS
 * NVIDIA provider (src/lib/llm.ts) — OpenAI-compatible /v1/chat/completions.
 *
 * The behavior is selected by the MODEL name sent in the request body, so a
 * single running instance covers the whole reliability matrix without
 * touching any Alpha OS code:
 *
 *   mock-success    → 200, JSON wrapped in markdown fences + prose
 *                     (superset JSON: status/note/answer/argument/rebuttal/
 *                      objection/final_statement/operator_guidance/...) so the
 *                      same model serves test_llm, CEO chat and committee runs
 *   mock-429        → 1st request: 429 + Retry-After: 1; then success
 *   mock-500        → always 500
 *   mock-401        → always 401
 *   mock-403        → always 403
 *   mock-404        → always 404
 *   mock-malformed  → 200 with a non-JSON body
 *   mock-empty      → 200 with an empty assistant message
 *   mock-slow       → sleeps 30s, then success (client timeout fires first)
 *
 * Auth: requires "Authorization: Bearer test-key-123", else 401 (verifies the
 * provider actually sends the key).
 *
 * Request log: GET /__log → {"counts": {model: n}}; GET /__reset clears it.
 * The log proves retry counts (429 retried, 401 NOT retried, etc.).
 *
 * Run: node scripts/test_nvidia_mock_server.mjs [port]
 */
import http from "node:http";

const PORT = Number(process.argv[2] || process.env.MOCK_PORT || 8899);
const EXPECTED_KEY = process.env.MOCK_KEY || "test-key-123";

const counts = {};

const SUPERSET = JSON.stringify({
  status: "ok",
  note: "connectivity verified via mock",
  answer: "MOCK-CEO-LLM-ANSWER: the committee is stable and all records are in order.",
  argument: "MOCK-BULL: the deterministic evidence supports a constructive stance with defined invalidation levels.",
  rebuttal: "MOCK-BEAR: valuation and event risk warrant caution before any exposure is added.",
  objection: "MOCK-RED: evidence depth is adequate; no material objection beyond standard risk controls.",
  final_statement: "MOCK-MASTER-FINAL-STATEMENT: the committee weighed all evidence and stands by the deterministic decision.",
  operator_guidance: "MOCK-OPERATOR-GUIDANCE: you decide — the system only researches.",
  message: "MOCK-BRIEFING-MESSAGE: desk ready, watchlist unchanged.",
  summary: "MOCK-EOD-SUMMARY: orderly session, no risk-limit breaches.",
  watchlist: ["RELIANCE", "TCS"],
  sufficient_evidence: true,
});

function openAiContent(model, content) {
  return JSON.stringify({
    id: "chatcmpl-mock-" + Math.random().toString(36).slice(2, 8),
    object: "chat.completion",
    created: Math.floor(Date.now() / 1000),
    model,
    choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }],
    usage: { prompt_tokens: 10, completion_tokens: 20, total_tokens: 30 },
  });
}

const server = http.createServer((req, res) => {
  const send = (status, body, headers = {}) => {
    res.writeHead(status, { "Content-Type": "application/json", ...headers });
    res.end(body);
  };

  if (req.method === "GET" && req.url === "/__log") {
    return send(200, JSON.stringify({ counts }));
  }
  if (req.method === "GET" && req.url === "/__reset") {
    for (const k of Object.keys(counts)) delete counts[k];
    return send(200, JSON.stringify({ reset: true }));
  }
  if (req.method !== "POST" || !req.url.startsWith("/v1/chat/completions")) {
    return send(404, JSON.stringify({ error: { message: "unknown route (use /v1/chat/completions)" } }));
  }

  let body = "";
  req.on("data", (c) => { body += c; if (body.length > 5e6) req.destroy(); });
  req.on("end", () => {
    const auth = req.headers["authorization"] || "";
    if (auth !== `Bearer ${EXPECTED_KEY}`) {
      return send(401, JSON.stringify({ error: { message: "mock: missing or invalid bearer key" } }));
    }
    let parsed = {};
    try { parsed = JSON.parse(body); } catch { /* keep {} */ }
    const model = String(parsed.model || "");
    counts[model] = (counts[model] || 0) + 1;

    const errBody = (msg) => JSON.stringify({ error: { message: msg, type: "mock" } });

    switch (model) {
      case "mock-success":
        // fenced JSON + surrounding prose: exercises the fence-stripping extractor
        return send(200, openAiContent(model, `Sure! Here is the JSON you asked for:\n\`\`\`json\n${SUPERSET}\n\`\`\`\nHope that helps.`));
      case "mock-429":
        if (counts[model] === 1) return send(429, errBody("mock rate limit"), { "Retry-After": "1" });
        return send(200, openAiContent(model, SUPERSET));
      case "mock-500":
        return send(500, errBody("mock internal error"));
      case "mock-401":
        return send(401, errBody("mock unauthorized"));
      case "mock-403":
        return send(403, errBody("mock forbidden"));
      case "mock-404":
        return send(404, errBody("mock model not found"));
      case "mock-malformed":
        return send(200, "this is definitely not json {{{");
      case "mock-empty":
        return send(200, openAiContent(model, ""));
      case "mock-slow":
        setTimeout(() => send(200, openAiContent(model, SUPERSET)), 30_000);
        return;
      default:
        return send(404, errBody(`mock: unknown model "${model}"`));
    }
  });
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`[mock-nim] listening on http://127.0.0.1:${PORT}/v1 (key: ${EXPECTED_KEY.slice(0, 4)}***)`);
});
