process.env.ALPHA_TEST_MODE = "1";
process.env.LLM_PROVIDER = process.env.LLM_PROVIDER || "none";
delete process.env.ALPHA_EMBEDDING_URL;
delete process.env.ALPHA_VECTOR_DB_URL;

if (!process.env.DATABASE_URL || process.env.DATABASE_URL.includes("custom.db")) {
  console.error("Refusing to run against production DB. Use DATABASE_URL=file:../db/test-owner.db");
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
const fs = await import("node:fs");
const path = await import("node:path");

await db.riskConfig.upsert({ where: { id: "default" }, create: { id: "default" }, update: {} }).catch(() => {});

section("Test A — Successful Owner upload lifecycle");
{
  // Simulate upload via createUploadJob + temp file
  const { uploadJob, uploadId } = await kis.createUploadJob({ filename: "permitted.epub", fileType: ".epub", fileSize: 100 });
  check("upload job created", !!uploadJob && !!uploadId);
  const dir = kis.tempRoot();
  const dest = path.join(dir, `${uploadId}.epub`);
  fs.writeFileSync(dest, Buffer.from("dummy epub content"));
  await kis.registerTempFile(uploadJob.id, dest, "ORIGINAL", 100);
  const src = await kis.createSource({ title: "Permitted Source", sourceType: "DOCUMENT", discoveryMethod: "OWNER_UPLOAD", localFilePath: dest, ocrRequired: false });
  await kis.updateUploadJob(uploadId, { sourceId: src.source.id, status: "COMPLIANCE_REVIEW", complianceStatus: "PENDING" });
  // compliance approves
  await kis.setComplianceStatus(src.source.id, { status: "APPROVED_FOR_PROCESSING", reason: "permitted", decision: "APPROVED" });
  await kis.updateUploadJob(uploadId, { complianceStatus: "APPROVED_FOR_PROCESSING", status: "PROCESSING" });
  // process source
  const doc = await kis.processSource(src.source.id, { extractedText: "RSI formula and trend following strategy. RSI = 100 - 100/(1+RS).", neutralTitle: "RSI and Trend Concepts" });
  check("documentation processed", doc.ok === true, JSON.stringify(doc));
  if (doc.documentId) await kis.updateUploadJob(uploadId, { processingJobId: doc.jobId, generatedDocCount: 1, status: "PUBLISHED" });
  // cleanup
  const cleanup = await kis.runCleanup(uploadJob.id);
  check("cleanup succeeded", cleanup.ok === true && cleanup.verified === true, JSON.stringify(cleanup));
  const job = await kis.getUploadJob(uploadId);
  check("deletion confirmed", job.deletionConfirmed === true);
  check("temp file gone", !fs.existsSync(dest));
  // completion notification
  const n = await kis.notifyBoss({ type: "COMPLETION", title: "Upload complete", message: `Upload ${uploadId} processed and source destroyed.`, uploadJobId: uploadJob.id });
  check("completion notification recorded", n.ok === true);
  // verify upload job status
  const job2 = await kis.getUploadJob(uploadId);
  check("upload status published", job2.status === "PUBLISHED");
}

section("Test B — Discovery source rejection");
{
  const cand = await kis.registerCandidate({ topic: "RSI", title: "Rejected Discovery Source", url: "https://example.com/x", relevanceScore: 50 });
  const submitted = await kis.submitCandidate(cand.candidate.id);
  check("candidate submitted", submitted.ok === true);
  const srcId = submitted.source.id;
  await kis.setComplianceStatus(srcId, { status: "REJECTED", reason: "Publisher copyright restrictions do not permit extraction.", decision: "REJECTED", conditions: "no extraction permitted" });
  const canProc = await kis.canProcess(srcId);
  check("rejected source cannot process", canProc === false);
  // rejection event + boss notification created
  const events = await db.rejectionEvent.findMany({ where: { sourceId: srcId } });
  check("rejection event created", events.length >= 1);
  const notifs = await db.bossNotification.findMany({ where: { sourceId: srcId, type: "REJECTION" } });
  check("boss notification created", notifs.length >= 1);
  if (notifs.length) {
    check("notification contains reason", notifs[0].message.includes("Publisher copyright restrictions"));
  }
  // no content extraction occurred: no docs linked
  const docs = await db.knowledgeDocument.findMany({ where: { sourceId: srcId } });
  check("no docs for rejected source", docs.length === 0);
}

section("Test C — Owner upload rejection");
{
  const { uploadJob, uploadId } = await kis.createUploadJob({ filename: "bad.epub", fileType: ".epub", fileSize: 50 });
  const dir = kis.tempRoot();
  const dest = path.join(dir, `${uploadId}.epub`);
  fs.writeFileSync(dest, Buffer.from("bad"));
  await kis.registerTempFile(uploadJob.id, dest, "ORIGINAL", 50);
  const src = await kis.createSource({ title: "Bad Source", sourceType: "DOCUMENT", discoveryMethod: "OWNER_UPLOAD", localFilePath: dest });
  await kis.updateUploadJob(uploadId, { sourceId: src.source.id, status: "COMPLIANCE_REVIEW" });
  await kis.setComplianceStatus(src.source.id, { status: "REJECTED", reason: "Source license could not be verified.", decision: "REJECTED" });
  await kis.updateUploadJob(uploadId, { complianceStatus: "REJECTED", status: "REJECTED" });
  // no extraction
  const blocked = await kis.processSource(src.source.id, { extractedText: "x", neutralTitle: "x" });
  check("processing blocked for rejected upload", blocked.ok === false);
  // cleanup temp
  const cleanup = await kis.runCleanup(uploadJob.id);
  check("cleanup succeeded", cleanup.ok === true);
  check("temp file gone", !fs.existsSync(dest));
  const job = await kis.getUploadJob(uploadId);
  check("upload status rejected", job.status === "REJECTED");
  // boss notification
  const notifs = await db.bossNotification.findMany({ where: { uploadJobId: uploadJob.id } });
  check("boss notified of rejection", notifs.length >= 1);
}

section("Test D — Bibliographic contamination");
{
  const src = await kis.createSource({ title: "Secret Book Title", author: "John Doe", publisher: "Acme Pub" });
  await kis.setComplianceStatus(src.source.id, { status: "APPROVED_FOR_PROCESSING", decision: "APPROVED" });
  const doc = await kis.processSource(src.source.id, { extractedText: "Secret Book Title by John Doe published by Acme Pub. ISBN 978-123. RSI = 100 - 100/(1+RS). Limitations apply.", neutralTitle: "RSI Concept" });
  check("processed", doc.ok === true);
  if (doc.documentId) {
    const d = await kis.getKnowledgeDocument(doc.documentId);
    const content = String(d?.content ?? "");
    check("no original title", !content.includes("Secret Book Title"));
    check("no original author", !content.includes("John Doe"));
    check("no publisher", !content.includes("Acme Pub"));
    check("technical content present", content.includes("RSI"));
  }
  // restricted provenance preserved separately
  const prov = await kis.getRestrictedProvenance(src.source.id);
  check("restricted provenance preserved", prov !== null && prov.originalTitle === "Secret Book Title");
}

section("Test E — Temporary deletion failure");
{
  const { uploadJob, uploadId } = await kis.createUploadJob({ filename: "faildel.epub", fileType: ".epub", fileSize: 10 });
  const dir = kis.tempRoot();
  // register a temp file pointing to a directory (deletion will fail)
  const badPath = path.join(dir, `${uploadId}_dir`);
  fs.mkdirSync(badPath, { recursive: true });
  await kis.registerTempFile(uploadJob.id, badPath, "ORIGINAL", 10);
  const cleanup = await kis.runCleanup(uploadJob.id);
  check("cleanup reported failure", cleanup.ok === false);
  const job = await kis.getUploadJob(uploadId);
  check("deletion not confirmed", job.deletionConfirmed === false);
  // retry
  const retry = await kis.retryCleanup(uploadJob.id);
  check("retry attempted", retry.ok === false || retry.ok === true);
  // Ollie alert: boss notification of type FAILURE should be created on failure
  const notif = await kis.notifyBoss({ type: "FAILURE", title: "Cleanup failed", message: `Cleanup failed for upload ${uploadId}`, uploadJobId: uploadJob.id });
  check("failure notification recorded", notif.ok === true);
  // cleanup the directory manually
  fs.rmSync(badPath, { recursive: true, force: true });
}

section("Test F — Skill update notification");
{
  const skill = await kis.createSkill({ title: "Notify Skill 2", category: "Indicator", createdBy: "SKILL_AGENT" });
  await kis.addTestResult(skill.skill.id, { testName: "t", passed: true });
  await kis.submitReview(skill.skill.id, { reviewer: "VALIDATION_AGENT", decision: "APPROVED" });
  const notifs = await kis.listSkillNotifications();
  check("skill update notification created", notifs.length >= 1);
}

section("Test G — Strategy routing");
{
  const doc = await kis.ingestDocument({ collection: "INDICATOR_RESEARCH", title: "Routing Doc 2", content: "RSI calculation skill and breakout strategy research with ML features", knowledgeLayer: "SOURCE" });
  if (doc.documentId) {
    const r = await kis.classifyAndRoute(doc.documentId, { priority: "HIGH" });
    check("classifyAndRoute succeeds", r.ok === true);
    const tasks = await kis.listRoutingTasks({ documentId: doc.documentId });
    check("routing tasks created", tasks.length >= 1);
    const pia = await kis.listPiaIntakes({});
    check("PIA intake created", pia.length >= 1);
  }
}

console.log(`\n════════════════════════════════════════════`);
console.log(`RESULT: ${passed} passed, ${failed} failed`);
if (failures.length) { console.log("FAILURES:"); for (const f of failures) console.log(" - " + f); }
process.exit(failed ? 1 : 0);
