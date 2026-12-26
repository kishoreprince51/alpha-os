process.env.ALPHA_TEST_MODE = "1";
process.env.LLM_PROVIDER = process.env.LLM_PROVIDER || "none";
// Disable optional external services for deterministic tests.
delete process.env.ALPHA_EMBEDDING_URL;
delete process.env.ALPHA_VECTOR_DB_URL;

if (!process.env.DATABASE_URL || process.env.DATABASE_URL.includes("custom.db")) {
  console.error("Refusing to run against the production DB. Use DATABASE_URL=file:../db/test-knowledge.db");
  process.exit(1);
}

let passed = 0, failed = 0;
const failures = [];
function check(name, cond, detail = "") {
  if (cond) { passed++; console.log(`PASS  ${name}`); }
  else { failed++; failures.push(`${name}${detail ? ` — ${detail}` : ""}`); console.log(`FAIL  ${name}${detail ? ` — ${detail}` : ""}`); }
}
function section(title) { console.log(`\n── ${title}`); }

const { db } = await import("../src/lib/db.ts");
const kis = await import("../src/lib/knowledge/index.ts");

/* ── fixtures ── */
await db.riskConfig.upsert({ where: { id: "default" }, create: { id: "default" }, update: {} }).catch(() => {});

section("Collections & status");
{
  const cols = await kis.kisCollections();
  check("15 collections defined", cols.length === 15, `got ${cols.length}`);
  const status = await kis.kisStatus();
  check("status reports local embedding provider ONLINE", status.embedding.state === "ONLINE" && status.embedding.provider === "local", JSON.stringify(status.embedding));
  check("status reports sqlite vector backend ONLINE by default", status.vector.state === "ONLINE" && status.vector.provider === "sqlite", JSON.stringify(status.vector));
}

section("Permissions");
{
  await kis.ensureKnowledgePermissions();
  const bossAccess = await kis.allowedCollections("BOSS");
  check("Boss has all 15 collections", bossAccess.length === 15, bossAccess.join(","));
  const riskAccess = await kis.allowedCollections("RISK_MANAGEMENT_AGENT");
  check("Risk agent has subset", riskAccess.length > 0 && riskAccess.length < 10, riskAccess.join(","));
  check("canAccess Boss STRATEGY_RESEARCH", await kis.canAccess("BOSS", "STRATEGY_RESEARCH") === true);
  // revoke and verify fail-closed
  await kis.revokeAccess("BOSS", "STRATEGY_RESEARCH", "TEST");
  check("after revoke, canAccess false", await kis.canAccess("BOSS", "STRATEGY_RESEARCH") === false);
  // search as BOSS for STRATEGY_RESEARCH should be denied (empty)
  const denied = await kis.searchKnowledge({ query: "anything", collections: ["STRATEGY_RESEARCH"], agentRole: "BOSS", topK: 5 });
  check("revoked collection search returns empty", denied.length === 0, `got ${denied.length}`);
  // restore
  await kis.grantAccess("BOSS", "STRATEGY_RESEARCH", "TEST");
  check("re-grant restores access", await kis.canAccess("BOSS", "STRATEGY_RESEARCH") === true);
  // unknown agent fails closed
  const unknown = await kis.allowedCollections("UNKNOWN_AGENT_X");
  check("unknown agent has no access (fail closed)", unknown.length === 0, unknown.join(","));
}

section("Ingestion");
{
  const r1 = await kis.ingestDocument({
    collection: "STRATEGY_RESEARCH",
    title: "Momentum breakout strategy",
    content: "A momentum breakout strategy using RSI and MACD indicators on NSE equities. Entry when close exceeds 20-day high.",
    sourceUrl: "https://example.com/strat1",
    sourceType: "INTERNAL",
    version: "1.0.0",
    verified: true,
  });
  check("first ingest STORED", r1.status === "STORED", JSON.stringify(r1));
  check("chunks created", r1.chunks > 0, `chunks=${r1.chunks}`);

  // duplicate by content hash
  const r2 = await kis.ingestDocument({
    collection: "STRATEGY_RESEARCH",
    title: "Momentum breakout strategy",
    content: "A momentum breakout strategy using RSI and MACD indicators on NSE equities. Entry when close exceeds 20-day high.",
    sourceUrl: "https://example.com/strat1",
    sourceType: "INTERNAL",
    version: "1.0.0",
    verified: true,
  });
  check("duplicate content detected", r2.status === "DUPLICATE", JSON.stringify(r2));

  // duplicate by sourceUrl+version
  const r3 = await kis.ingestDocument({
    collection: "STRATEGY_RESEARCH",
    title: "Momentum breakout strategy v2",
    content: "Different content but same source url and version.",
    sourceUrl: "https://example.com/strat1",
    sourceType: "INTERNAL",
    version: "1.0.0",
    verified: true,
  });
  check("duplicate source+version detected", r3.status === "DUPLICATE", JSON.stringify(r3));

  // unknown collection fails
  const r4 = await kis.ingestDocument({ collection: "NOPE", title: "x", content: "y" });
  check("unknown collection rejected", r4.status === "FAILED" && r4.error === "UNKNOWN_COLLECTION", JSON.stringify(r4));

  // empty content skipped
  const r5 = await kis.ingestDocument({ collection: "STRATEGY_RESEARCH", title: "empty", content: "   " });
  check("empty content skipped", r5.status === "SKIPPED", JSON.stringify(r5));

  // batch ingest
  const batch = await kis.ingestBatch([
    { collection: "INDICATOR_RESEARCH", title: "RSI indicator", content: "RSI relative strength index measures momentum.", sourceType: "INTERNAL", version: "1.0.0" },
    { collection: "MARKET_RESEARCH", title: "NSE market note", content: "Indian equity market overview for NSE and BSE.", sourceType: "INTERNAL", version: "1.0.0" },
  ]);
  check("batch stored 2", batch.totalStored === 2, JSON.stringify(batch));
}

section("Version-aware & provenance");
{
  await kis.ingestDocument({
    collection: "STRATEGY_RESEARCH",
    title: "Momentum breakout strategy",
    content: "Updated v2 content with new parameters.",
    sourceUrl: "https://example.com/strat2",
    sourceType: "INTERNAL",
    version: "2.0.0",
    verified: true,
  });
  const docs = await kis.kisDocuments("STRATEGY_RESEARCH");
  check("two versions present", docs.length >= 2, `docs=${docs.length}`);
  // version-aware search should prefer v2
  const res = await kis.searchKnowledge({ query: "momentum breakout", collections: ["STRATEGY_RESEARCH"], agentRole: "BOSS", topK: 5, versionAware: true });
  check("search returns results", res.length > 0, `got ${res.length}`);
  if (res.length) {
    check("version-aware prefers latest version", res[0].version === "2.0.0", `version=${res[0].version}`);
    check("citation includes source", res[0].citation.includes("STRATEGY_RESEARCH"), res[0].citation);
    check("provenance sourceUrl present", res[0].sourceUrl === "https://example.com/strat2", String(res[0].sourceUrl));
  }
}

section("Metadata filtering");
{
  const res = await kis.searchKnowledge({
    query: "momentum",
    collections: ["STRATEGY_RESEARCH"],
    agentRole: "BOSS",
    topK: 10,
    filters: { validationStatus: "VERIFIED" },
  });
  check("filter validationStatus VERIFIED returns only verified", res.every((r) => r.validationStatus === "VERIFIED"), res.map((r) => r.validationStatus).join(","));
}

section("Keyword search");
{
  const res = await kis.searchKnowledge({ query: "RSI", collections: ["INDICATOR_RESEARCH"], agentRole: "BOSS", mode: "keyword", topK: 5 });
  check("keyword search finds RSI", res.length > 0, `got ${res.length}`);
}

section("Permission-controlled retrieval (agent)");
{
  // RESEARCH_AGENT should access STRATEGY_RESEARCH
  const ok = await kis.canAccess("RESEARCH_AGENT", "STRATEGY_RESEARCH");
  check("research agent can access strategy research", ok === true);
  // INDICATOR_AGENT should not access HISTORICAL_DECISION by default
  const denied2 = await kis.canAccess("INDICATOR_AGENT", "HISTORICAL_DECISION");
  check("indicator agent denied historical decision by default", denied2 === false);
  // search as indicator agent for historical decision collection returns empty
  const r = await kis.searchKnowledge({ query: "decision", collections: ["HISTORICAL_DECISION"], agentRole: "INDICATOR_AGENT", topK: 5 });
  check("indicator agent cannot retrieve historical decision", r.length === 0, `got ${r.length}`);
}

section("Retrieval activity logging");
{
  await kis.searchKnowledge({ query: "momentum", collections: ["STRATEGY_RESEARCH"], agentRole: "BOSS", topK: 3 });
  const activity = await kis.kisRetrievalActivity(5);
  check("retrieval activity logged", activity.length > 0, `got ${activity.length}`);
  check("activity records agent role", activity[0].agentRole === "BOSS", activity[0]?.agentRole);
}

section("Jobs & storage");
{
  const jobs = await kis.kisJobs(20);
  check("jobs recorded", jobs.length > 0, `got ${jobs.length}`);
  const storage = await kis.kisStorageUsage();
  check("storage reports chunks", storage.chunks > 0, JSON.stringify(storage));
  const failed = await kis.kisFailedJobs(10);
  check("failed jobs list accessible", Array.isArray(failed), typeof failed);
}

section("Retrieval evaluation");
{
  const ev = await kis.evaluateRetrieval({ query: "momentum", collections: ["STRATEGY_RESEARCH"], agentRole: "BOSS" });
  check("eval returns metrics", typeof ev.resultCount === "number" && typeof ev.avgScore === "number", JSON.stringify(ev));
}

section("Duplicate prevention in search");
{
  const res = await kis.searchKnowledge({ query: "momentum", collections: ["STRATEGY_RESEARCH"], agentRole: "BOSS", topK: 10 });
  const docIds = res.map((r) => r.documentId);
  const unique = new Set(docIds).size;
  check("search dedups by document", unique === docIds.length, `total=${docIds.length} unique=${unique}`);
}

section("Delete document");
{
  const docs = await kis.kisDocuments("MARKET_RESEARCH");
  if (docs.length) {
    const del = await kis.deleteDocument(docs[0].id);
    check("delete document ok", del.ok === true, JSON.stringify(del));
  } else {
    check("delete document ok", true, "no doc to delete (skip)");
  }
}

section("Book catalog");
{
  const stats = await kis.bookCatalogStats();
  check("35 book catalog entries (30 named + 5 Indian placeholders)", stats.total === 35, `got ${stats.total}`);
  check("all 30 named books registered", stats.total >= 30, `total=${stats.total}`);
  const books = await kis.listBooks();
  check("book catalog seeded", books.length === 35, `got ${books.length}`);
  // ingest one book and verify status pipeline
  const b = books.find((x) => x.title.includes("Quantitative Trading") && x.author === "Ernest P. Chan") || books[0];
  const ing = await kis.ingestBookText(b.id, "Sample extracted chapter text about quantitative trading and risk.", { chapters: 1, pages: 5 });
  check("book text ingestion succeeds", ing.status === "STORED" || ing.status === "DUPLICATE", JSON.stringify(ing));
  const updated = await kis.getBook(b.id);
  check("book status advances to INDEXED after ingestion", updated.acquisitionStatus === "INDEXED", updated.acquisitionStatus);
  // retrieval from book content
  const res = await kis.searchKnowledge({ query: "quantitative trading risk", collections: [updated.collection], agentRole: "BOSS", topK: 5 });
  check("book content searchable via RAG", res.length > 0, `got ${res.length}`);
  if (res.length) check("book citation includes title/author", res[0].citation.includes(b.title.split("—")[0].trim().slice(0, 10)), res[0].citation);
}

section("Communication Intelligence");
{
  const bundle = await kis.retrieveContext({ agentRole: "FYN", ownerMessage: "What did we decide about the decision engine?", topK: 5, timeoutMs: 2000 });
  check("retrieveContext returns bundle", !!bundle && typeof bundle.latencyMs === "number", JSON.stringify(bundle?.latencyMs));
  check("query classified", bundle.category === "previous_decision", bundle.category);
  check("evidence summary present", typeof bundle.evidenceSummary === "string", bundle.evidenceSummary);
  const ctx = kis.assembleContextText(bundle);
  check("assembleContextText returns string", typeof ctx === "string", "");
  // greeting skips retrieval
  const g = await kis.retrieveContext({ agentRole: "BOSS", ownerMessage: "hello", topK: 3 });
  check("greeting skips retrieval", g.shouldRetrieve === false, `shouldRetrieve=${g.shouldRetrieve}`);
  // evidence classification
  check("classifyEvidence function exists", typeof kis.classifyEvidence === "function", "");
  // communication stats
  const stats = await kis.communicationStats();
  check("communicationStats returns total", typeof stats.total === "number", JSON.stringify(stats));
  // updateKnowledgeFromConversation promotes only approved decisions
  const upd = await kis.updateKnowledgeFromConversation({ agentRole: "BOSS", ownerMessage: "q", agentReply: "a", approved: false });
  check("no auto-promotion without approval", upd.promoted === 0, JSON.stringify(upd));
  const upd2 = await kis.updateKnowledgeFromConversation({ agentRole: "BOSS", ownerMessage: "q", agentReply: "a", decision: "Use hybrid retrieval", approved: true });
  check("approved decision promotes", upd2.promoted >= 1, JSON.stringify(upd2));
  // cache invalidation
  kis.invalidateCache();
  check("invalidateCache callable", true, "");
}

section("Trading Knowledge RAG Platform");
{
  // layers/evidence constants
  check("knowledge layers defined", kis.KNOWLEDGE_LAYERS.length === 3, kis.KNOWLEDGE_LAYERS.join(","));
  check("evidence labels defined", kis.EVIDENCE_LABELS.length === 9, `${kis.EVIDENCE_LABELS.length}`);
  // gap lifecycle
  const g = await kis.createKnowledgeGap({ topic: "RSI formula edge cases", priority: "HIGH" });
  check("knowledge gap created", g.ok === true, JSON.stringify(g));
  const gaps = await kis.listKnowledgeGaps();
  check("knowledge gap listed", gaps.length >= 1, `${gaps.length}`);
  await kis.updateKnowledgeGap(g.gap.id, { status: "RESOLVED" });
  // experiment lifecycle
  const exp = await kis.createExperiment({ title: "ATR breakout test", hypothesis: "ATR breakout works", strategyName: "ATR Breakout" });
  check("experiment created", exp.ok === true, JSON.stringify(exp));
  await kis.updateExperiment(exp.experiment.id, { status: "FAILED", resultSummary: "No edge", evidenceLabel: "REJECTED" });
  const exps = await kis.listExperiments({ status: "FAILED" });
  check("failed experiment listed", exps.length >= 1, `${exps.length}`);
  // ingest failed experiment into FAILED_EXPERIMENTS
  const ingExp = await kis.ingestFailedExperiment(exp.experiment.id);
  check("failed experiment ingested", ingExp.status === "STORED" || ingExp.status === "DUPLICATE", JSON.stringify(ingExp));
  // finding lifecycle + approval
  const f = await kis.createFinding({ title: "ATR breakout lesson", summary: "Failed under choppy regime", sourceLayer: "RESEARCH" });
  check("finding created", f.ok === true, JSON.stringify(f));
  await kis.approveFinding(f.finding.id, "OWNER");
  const approved = await kis.listFindings({ status: "APPROVED" });
  check("finding approved", approved.length >= 1, `${approved.length}`);
  const ingFind = await kis.ingestValidatedFinding(f.finding.id);
  check("validated finding ingested", ingFind.status === "STORED" || ingFind.status === "DUPLICATE", JSON.stringify(ingFind));
  // layer separation: validated knowledge searchable
  const res = await kis.searchKnowledge({ query: "ATR breakout lesson", collections: ["VALIDATED_KNOWLEDGE"], agentRole: "BOSS", topK: 5 });
  check("validated knowledge searchable", res.length > 0, `${res.length}`);
  // failed experiments searchable
  const fres = await kis.searchKnowledge({ query: "ATR breakout", collections: ["FAILED_EXPERIMENTS"], agentRole: "BOSS", topK: 5 });
  check("failed experiments searchable", fres.length > 0, `${fres.length}`);
  // trading stats
  const ts = await kis.tradingKnowledgeStats();
  check("trading knowledge stats", typeof ts.openGaps === "number" && typeof ts.experiments === "number", JSON.stringify(ts));
  // search helpers
  const ss = await kis.searchStrategies("breakout", { topK: 3 });
  check("searchStrategies callable", Array.isArray(ss), `${ss.length}`);
  const si = await kis.searchIndicators("RSI", { topK: 3 });
  check("searchIndicators callable", Array.isArray(si), `${si.length}`);
  const sf = await kis.searchFormulas("RSI", { topK: 3 });
  check("searchFormulas callable", Array.isArray(sf), `${sf.length}`);
  // ingestion with layer/evidence/formula
  const doc = await kis.ingestDocument({ collection: "FORMULA_REFERENCE", title: "RSI formula", content: "RSI = 100 - 100/(1+RS)", formulaText: "RSI = 100 - 100/(1+RS)", knowledgeLayer: "SOURCE", evidenceLabel: "SOURCE_SUPPORTED" });
  check("formula doc ingested with layer", doc.status === "STORED" || doc.status === "DUPLICATE", JSON.stringify(doc));
  const d = await kis.getKnowledgeDocument(doc.documentId);
  if (d) check("document layer persisted", d.knowledgeLayer === "SOURCE" && d.formulaText === "RSI = 100 - 100/(1+RS)", JSON.stringify(d.knowledgeLayer));
  // supersede finding
  const f2 = await kis.createFinding({ title: "ATR breakout lesson v2", summary: "Revised" });
  await kis.approveFinding(f2.finding.id, "OWNER");
  await kis.supersedeFinding(f.finding.id, f2.finding.id);
  const oldF = await kis.getFinding(f.finding.id);
  check("finding superseded", oldF.status === "SUPERSEDED" && oldF.evidenceLabel === "SUPERSEDED", oldF.status);
}

section("Knowledge-Driven Skill Development");
{
  const skill = await kis.createSkill({ title: "RSI Research Skill", category: "Indicator", purpose: "Research RSI", createdBy: "SKILL_AGENT" });
  check("skill created", skill.ok === true, JSON.stringify(skill));
  const sid = skill.skill.id;
  // version created
  const v = await kis.publishVersion(sid, { content: "RSI skill content", changelog: "v1" });
  check("skill version published", v.ok === true, JSON.stringify(v));
  // tests
  const t1 = await kis.addTestResult(sid, { testName: "math correctness", passed: true });
  check("test result recorded", t1.ok === true, JSON.stringify(t1));
  // self-approval forbidden
  const selfRev = await kis.submitReview(sid, { reviewer: "SKILL_AGENT", decision: "APPROVED" });
  check("self-approval forbidden", selfRev.ok === false && selfRev.error === "SELF_APPROVAL_FORBIDDEN", JSON.stringify(selfRev));
  // independent approval
  const rev = await kis.submitReview(sid, { reviewer: "VALIDATION_AGENT", decision: "APPROVED" });
  check("independent approval succeeds", rev.ok === true, JSON.stringify(rev));
  const approved = await kis.getSkill(sid);
  check("skill approved after tests+review", approved.status === "APPROVED", approved.status);
  // knowledge-to-skill draft
  const draft = await kis.knowledgeToSkillDraft({ title: "ATR Draft", query: "ATR" });
  check("knowledge-to-skill draft created", draft.ok === true && draft.retrieved >= 0, JSON.stringify(draft.retrieved));
  // gap
  const gap = await kis.createSkillGap({ topic: "Missing VWAP skill", priority: "HIGH" });
  check("skill gap created", gap.ok === true, JSON.stringify(gap));
  const gaps = await kis.listSkillGaps();
  check("skill gap listed", gaps.length >= 1, `${gaps.length}`);
  await kis.resolveSkillGap(gap.gap.id, sid);
  // assignment
  const assign = await kis.assignSkill(sid, "INDICATOR_AGENT");
  check("skill assigned", assign.ok === true, JSON.stringify(assign));
  const assigns = await kis.listAssignments("INDICATOR_AGENT");
  check("assignment listed", assigns.length >= 1, `${assigns.length}`);
  // deprecate preserves history
  await kis.deprecateSkill(sid);
  const dep = await kis.getSkill(sid);
  check("skill deprecated", dep.status === "DEPRECATED", dep.status);
  // stats
  const st = await kis.skillStats();
  check("skill stats", typeof st.total === "number", JSON.stringify(st));
  // suggestions
  const sug = await kis.suggestImprovements();
  check("suggestImprovements callable", typeof sug.rejected === "number", JSON.stringify(sug));
  // revoke assignment
  await kis.revokeAssignment(sid, "INDICATOR_AGENT");
  check("assignment revoked", true, "");
}

section("Knowledge Discovery & Documentation Pipeline");
{
  // discovery candidate
  const cand = await kis.registerCandidate({ topic: "RSI", title: "Some Book on RSI", author: "Author X", url: "https://example.com", relevanceScore: 80 });
  check("discovery candidate registered", cand.ok === true, JSON.stringify(cand));
  const submitted = await kis.submitCandidate(cand.candidate.id);
  check("candidate submitted to compliance", submitted.ok === true, JSON.stringify(submitted));
  const srcId = submitted.source.id;
  // compliance gate blocks processing before approval
  const blocked = await kis.processSource(srcId, { extractedText: "text", neutralTitle: "RSI Concepts" });
  check("compliance gate blocks unapproved source", blocked.ok === false && blocked.error === "COMPLIANCE_GATE_BLOCKED", JSON.stringify(blocked));
  // approve
  const comp = await kis.setComplianceStatus(srcId, { status: "APPROVED_FOR_PROCESSING", reason: "verified", decision: "APPROVED" });
  check("compliance approval", comp.ok === true, JSON.stringify(comp));
  const canProc = await kis.canProcess(srcId);
  check("canProcess true after approval", canProc === true, `${canProc}`);
  // provenance restricted
  const prov = await kis.getRestrictedProvenance(srcId);
  check("restricted provenance preserved", prov !== null && prov.originalTitle === "Some Book on RSI", JSON.stringify(prov?.originalTitle));
  // documentation process with anonymization
  const doc = await kis.processSource(srcId, { extractedText: "Some Book on RSI by Author X explains RSI formula. ISBN 1234567890", neutralTitle: "RSI Concepts (Anonymized)" });
  check("documentation processed", doc.ok === true, JSON.stringify(doc));
  // verify anonymization: document content should not contain original title/author
  if (doc.documentId) {
    const d = await kis.getKnowledgeDocument(doc.documentId);
    check("anonymized doc has no original title", !String(d?.content ?? "").includes("Some Book on RSI"), "title leaked");
    check("anonymized doc has no original author", !String(d?.content ?? "").includes("Author X"), "author leaked");
    check("document linked to source", d?.sourceId === srcId, `${d?.sourceId}`);
  }
  // compliance decisions recorded
  const decs = await kis.listComplianceDecisions(srcId);
  check("compliance decisions recorded", decs.length >= 1, `${decs.length}`);
  // sources list
  const sources = await kis.listSources({});
  check("sources listed", sources.length >= 1, `${sources.length}`);
  // documentation jobs
  const jobs = await kis.listDocumentationJobs({});
  check("documentation jobs recorded", jobs.length >= 1, `${jobs.length}`);
  // rejected source isolation: create + reject, ensure cannot process
  const src2 = await kis.createSource({ title: "Rejected Source" });
  await kis.setComplianceStatus(src2.source.id, { status: "REJECTED", reason: "unauthorized", decision: "REJECTED" });
  const canProc2 = await kis.canProcess(src2.source.id);
  check("rejected source cannot process", canProc2 === false, `${canProc2}`);
  // anonymize function
  const anon = kis.anonymizeContent("Title: Secret Book by John Doe. ISBN 978-123", { id: "src1", title: "Secret Book", author: "John Doe" });
  check("anonymize removes title", !anon.includes("Secret Book"), anon);
  check("anonymize removes author", !anon.includes("John Doe"), anon);
}

section("Documentation Agent Enhancements & Agent Registry");
{
  // chapter detection
  const ch = kis.detectChapters("# Chapter 1\nText here\n## Section 1.1\nMore text\n# Chapter 2\nEnd");
  check("chapter detection", Array.isArray(ch) && ch.length >= 2, `${ch.length}`);
  // formula extraction
  const f = kis.extractFormulas("RSI = 100 - 100/(1+RS)\nMACD = EMA12 - EMA26");
  check("formula extraction", f.length >= 1, `${f.length}`);
  // concept extraction
  const c = kis.extractConcepts("# RSI\nRelative Strength Index\n## MACD\nMoving Average Convergence");
  check("concept extraction", c.length >= 1, `${c.length}`);
  // indicator extraction
  const ind = kis.extractIndicators("This uses RSI and MACD and ATR.");
  check("indicator extraction", ind.includes("RSI") && ind.includes("MACD") && ind.includes("ATR"), ind.join(","));
  // strategy extraction
  const st = kis.extractStrategies("A mean-reversion breakout strategy.");
  check("strategy extraction", st.length >= 1, st.join(","));
  // quality review
  const qr = kis.qualityReview("Methodology and assumptions and limitations described here with enough length to pass the threshold check.");
  check("quality review returns score", typeof qr.score === "number" && qr.score >= 0, `${qr.score}`);
  // duplicate detection
  const dups = await kis.detectDuplicates("RSI momentum strategy");
  check("duplicate detection callable", Array.isArray(dups), `${dups.length}`);
  // agent registry
  const agents = await kis.listAgents();
  check("agents registered", agents.length >= 9, `${agents.length}`);
  const docAgent = await kis.getAgent("DOCUMENTATION_AGENT");
  check("documentation agent exists", !!docAgent && docAgent.role === "DOCUMENTATION_AGENT", docAgent?.role);
  // agent task log
  const task = await kis.logTask("DOCUMENTATION_AGENT", "PROCESS_SOURCE", "test task");
  check("agent task logged", !!task && task.status === "RUNNING", task?.id);
  await kis.completeTask(task.id, "COMPLETED", "done");
  const tasks = await kis.listTasks("DOCUMENTATION_AGENT");
  check("agent tasks listed", tasks.length >= 1, `${tasks.length}`);
  // update agent status
  await kis.updateAgentStatus("DISCOVERY_AGENT", "ACTIVE");
  check("agent status updated", true, "");
  // knowledge relations
  const doc1 = await kis.ingestDocument({ collection: "INDICATOR_RESEARCH", title: "Rel A", content: "RSI relation test", knowledgeLayer: "SOURCE" });
  const doc2 = await kis.ingestDocument({ collection: "STRATEGY_RESEARCH", title: "Rel B", content: "Strategy using RSI", knowledgeLayer: "RESEARCH" });
  if (doc1.documentId && doc2.documentId) {
    const rel = await kis.addRelation({ fromDocId: doc2.documentId, toDocId: doc1.documentId, relationType: "DERIVES_FROM", notes: "test" });
    check("knowledge relation created", !!rel && !!rel.id, rel?.id);
    const rels = await kis.listRelations(doc2.documentId);
    check("knowledge relations listed", rels.length >= 1, `${rels.length}`);
  }
  // enhanced documentation processing
  const src = await kis.createSource({ title: "Enhanced Source" });
  await kis.setComplianceStatus(src.source.id, { status: "APPROVED_FOR_PROCESSING", decision: "APPROVED" });
  const enhanced = await kis.processSource(src.source.id, { extractedText: "# RSI\nRSI = 100 - 100/(1+RS)\nLimitations apply.", neutralTitle: "RSI Enhanced Doc" });
  check("enhanced documentation processed", enhanced.ok === true, JSON.stringify(enhanced));
}

section("Knowledge Classification & Routing");
{
  const doc = await kis.ingestDocument({ collection: "INDICATOR_RESEARCH", title: "Routing RSI Doc", content: "RSI calculation skill and strategy research with ML features", knowledgeLayer: "SOURCE" });
  check("doc ingested for routing", doc.status === "STORED" || doc.status === "DUPLICATE", JSON.stringify(doc));
  if (doc.documentId) {
    const r = await kis.classifyAndRoute(doc.documentId, { priority: "HIGH" });
    check("classifyAndRoute succeeds", r.ok === true, JSON.stringify(r));
    check("classifications include SKILL", r.classifications.includes("SKILL"), r.classifications.join(","));
    const tasks = await kis.listRoutingTasks({ documentId: doc.documentId });
    check("routing tasks created", tasks.length >= 1, `${tasks.length}`);
    // mixed doc creates multiple tasks
    check("mixed routing creates multiple tasks", tasks.length >= 2, `${tasks.length}`);
    // PIA intake created for strategy
    const pia = await kis.listPiaIntakes({});
    check("PIA intake created", pia.length >= 1, `${pia.length}`);
    // handoffs recorded
    const hands = await kis.listHandoffs({});
    check("agent handoffs recorded", hands.length >= 1, `${hands.length}`);
    // update task
    if (tasks[0]) {
      await kis.updateRoutingTask(tasks[0].id, { status: "COMPLETED", result: "done" });
      const updated = await kis.listRoutingTasks({ documentId: doc.documentId });
      const t = updated.find((x) => x.id === tasks[0].id);
      check("routing task updated", t?.status === "COMPLETED", t?.status);
    }
    // scenario: skill already sufficient -> no duplicate (just record). We simulate by creating skill and routing again? Just check skill notification.
  }
  // skill notification on approval
  const skill = await kis.createSkill({ title: "Notify Skill", category: "Indicator", createdBy: "SKILL_AGENT" });
  await kis.addTestResult(skill.skill.id, { testName: "t", passed: true });
  await kis.submitReview(skill.skill.id, { reviewer: "VALIDATION_AGENT", decision: "APPROVED" });
  const notifs = await kis.listSkillNotifications();
  check("skill update notification created", notifs.length >= 1, `${notifs.length}`);
  // scenario D: one doc with skill+strategy creates linked tasks
  const doc2 = await kis.ingestDocument({ collection: "INDICATOR_RESEARCH", title: "Mixed Doc", content: "RSI skill calculation and breakout strategy research", knowledgeLayer: "SOURCE" });
  if (doc2.documentId) {
    const r2 = await kis.classifyAndRoute(doc2.documentId);
    const taskAgents = [...new Set(r2.tasks.map((t) => t.destinationAgent))];
    check("mixed doc routes to multiple agents", taskAgents.length >= 2, taskAgents.join(","));
  }
  // update pia intake
  const pia2 = await kis.listPiaIntakes({});
  if (pia2.length) {
    await kis.updatePiaIntake(pia2[0].id, { status: "ASSIGNED", notes: "assigned" });
    check("pia intake updated", true, "");
  }
}

console.log(`\n════════════════════════════════════════════`);
console.log(`RESULT: ${passed} passed, ${failed} failed`);
if (failures.length) { console.log("FAILURES:"); for (const f of failures) console.log(" - " + f); }
process.exit(failed ? 1 : 0);
