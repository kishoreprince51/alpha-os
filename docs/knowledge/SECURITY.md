# Security & Governance — Knowledge / Vector RAG

## Authentication & tenancy

- Every knowledge API route calls existing `ownerGuard()` (database-checked owner session; 401 verified over HTTP for `/api/knowledge/health` without a cookie).
- Single-owner deployment: human access is the authenticated owner. `ownerKey` (default `OWNER`) scopes owner reads; another owner key is not visible.
- Agent access uses server-side profiles (`agents.ts`); the `/api/knowledge/agent` route does not accept a client-supplied principal or owner-scope flag. The CEO/BOSS owner-chat context is granted only by trusted server code (`ceo.ts` passes `principal: "OWNER"`).

## Permission model (fail-closed)

1. **Collection permission** — `KnowledgePermission` (agentRole × collection). Unknown agents have no rows → zero access (`allowedCollections` returns empty, `retrieveForAgent` returns `UNKNOWN_AGENT`).
2. **Document access scope** —
   - `OWNER`: owner principal, or CEO/BOSS agent with trusted `allowOwnerScope` (owner chat). Other agents are denied.
   - `DEPARTMENT`: only agents whose department matches (CEO/BOSS may read all departments). Other department agents are denied.
   - `OFFICE`: any agent with collection permission.
   - Unknown scope values are denied.
3. **Department isolation** — `AGENT_DEPARTMENT` in `collections.ts`.
4. **Owner key isolation** — owner reads compare `document.ownerKey` to the requesting owner key.
5. Denial counts are recorded in search metadata (`deniedByPermission`); permissions are enforced inside `searchKnowledgeDetailed`, so no agent-specific vector search path can bypass them.

Tests (`scripts/test_vector_rag.mjs` → "Permission isolation"): owner sees OWNER doc; BOSS agent without owner scope cannot; CEO owner context can; RISK_AGENT cannot read TRADING department doc; TRADING_AGENT can; INDICATOR_AGENT denied collection returns empty; unknown agent fails closed.

## Upload security

- Extension allow-list: `.pdf .docx .xlsx .csv .md .markdown .txt .html .htm`.
- Size limit: `ALPHA_MAX_UPLOAD_BYTES` (default 50 MB), enforced before reading/storing.
- Filename sanitisation: `safeUploadFilename` uses basename, strips path separators, control characters and leading dots; stored file name is generated (`upl_<random>.<ext>`), so path traversal is impossible.
- ZIP parser limits: max 2000 entries, 40 MB per entry, 120 MB total uncompressed, only stored/deflate methods; rejects corrupt/truncated archives.
- PDF parser: regex/byte parsing with no code execution; image-only PDFs rejected with `needsOcr`.
- HTML: `<script>`, `<style>`, `<noscript>` and comments stripped before indexing.
- Original file preserved under `data/knowledge-originals/` (never served as a route; uploaded files are parsed from the in-memory buffer).

## Prompt-injection resistance

- Retrieved chunks are treated as untrusted data. `buildRetrievedContext()` wraps every chunk in `<retrieved_source ...>` with a header stating the content is DATA and not instructions; role policy notes are added (e.g. Trading Agent: retrieved text never overrides risk limits or authorizes trading).
- `scanForPromptInjection()` detects instruction override, system-prompt extraction, role override, control bypass, secret exfiltration, URL exfiltration and code execution phrases.
- Lines matching those patterns are replaced with `[REMOVED: text resembling an instruction to the AI was filtered from retrieved data]` in the context sent to an LLM; the original stored document is unchanged. `flaggedInjection`/`injectionPatterns` and warning `PROMPT_INJECTION_FILTERED` are returned.
- Communication layer `assembleContextText` labels retrieved text as untrusted and filters instruction-like lines.
- Tests: prompt-injection section of `scripts/test_vector_rag.mjs` (excerpt neutralised, no "Ignore all previous instructions" in LLM context; scanner detects bypass phrase).

## Sensitive data handling

- No secrets are stored in knowledge documents by the application; `AuditLog` details contain only IDs/counts/error codes.
- No document text is sent to any external service in the default configuration. Optional Ollama/OpenAI-compatible endpoints are local/operator-configured.
- Transactional trading data (orders, positions, candles, transactions) is not indexed into vector storage.

## Audit logging

- Ingestion/delete/failures → `AuditLog` (`KNOWLEDGE_INGESTED`, `KNOWLEDGE_DELETED`, `KNOWLEDGE_INGEST_FAILED`, `KNOWLEDGE_VECTOR_INDEX_FAILED`).
- Retrieval → `KnowledgeRetrievalLog` (agentRole, query, collections, filters, citations, resultCount, topScore, mode, topK, latencyMs, warningsJson).
- Upload lifecycle → `UploadJob`, `TemporaryFile`, `KnowledgeSource`, `SourceProvenance`.

## Known security limitations

- Vector store files (`vectorJson`, chunk content) are protected by OS file permissions, not encrypted at rest.
- Single-owner app: no multi-user account system exists; "user-level access control" is owner login + `ownerKey` isolation.
- PDF/DOCX/XLSX parsers are in-process Node code (no sandbox); limits reduce but do not eliminate parser DoS risk for hostile files.
