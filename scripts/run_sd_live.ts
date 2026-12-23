/**
 * LIVE SKILLSDIRECTORY DISCOVERY RUN (one-shot, real provider).
 *
 * Proves the pipeline works end-to-end against the real SkillsDirectory
 * Registry API (public, no key configured → documented fallback mode).
 * Every request is counted by the shared quota controller (80/day ceiling).
 * Results land in the dev DB as research candidates — nothing is installed.
 *
 * Run: bun --conditions=react-server scripts/run_sd_live.ts
 */
process.env.SKILLS_HEALTH_HOUR_IST = process.env.SKILLS_HEALTH_HOUR_IST ?? "7";

const { runSdDiscovery, sdStatus } = await import("../src/lib/skills/sd/discovery.ts");
const { quotaStatus } = await import("../src/lib/skills/sd/quota.ts");

console.log("=== LIVE SkillsDirectory discovery (registry fallback mode) ===");
const before = await quotaStatus();
console.log(`ledger before: used=${before.used}/${before.ceiling} cacheHits=${before.cacheHits} errors=${before.errors}`);

const result = await runSdDiscovery("SD_MANUAL", { notify: false });
console.log(`status: ${result.status}`);
console.log(`searches executed: ${result.searchesExecuted} (planned ${result.searchesPlanned}), details fetched: ${result.detailsFetched}`);
console.log(`candidates stored: ${result.candidatesStored}, gate-rejected: ${result.candidatesRejected}, duplicates: ${result.duplicates}, unverified: ${result.unverified}`);
console.log(`quota after: used=${result.quota.used}/${result.quota.ceiling} remaining=${result.quota.remaining} cacheHits=${result.quota.cacheHits}`);
console.log(`v1 available: ${result.v1Available}`);
if (result.error) console.log(`ERROR: ${result.error}`);
console.log("--- log ---");
for (const line of result.log) console.log("  " + line);

const status = await sdStatus();
console.log("=== sdStatus ===");
console.log(JSON.stringify({
  mode: status.client.mode,
  quota: { used: status.quota.used, ceiling: status.quota.ceiling, cacheHits: status.quota.cacheHits, errors: status.quota.errors },
  candidates: status.candidates.byGate,
  candidateSample: status.candidates.recent.slice(0, 6).map((c) => ({ name: c.name, gate: c.gate, status: c.status, licence: c.licence, url: c.sourceUrl })),
  lastDiscovery: status.lastDiscovery ? { skillsFound: status.lastDiscovery.skillsFound } : null,
}, null, 1));
process.exit(0);
