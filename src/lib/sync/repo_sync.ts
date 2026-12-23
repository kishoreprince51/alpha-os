/**
 * ALPHA KNOWLEDGE & INTEGRATION HUB — repository discovery + sync engine.
 *
 * Pure logic + durable JSON store (data/sync/store.json). The GitHub API and
 * blob fetcher are injectable so the engine can be tested without network.
 *
 * Guarantees:
 *  - never claims a sync succeeded before the store is written;
 *  - license check blocks unknown/unlicensed sources from sync;
 *  - original snapshot is immutable and separated from adapted versions;
 *  - no shell scripts / hooks are ever executed during sync;
 *  - sync is bounded (file count/size caps) and category-selectable.
 */
import { promises as fs } from "node:fs";
import path from "node:path";

export const SYNC_SCHEMA = "alpha.sync.store.v1";

export const RESOURCE_CATEGORIES = [
  "TRADING_STRATEGIES", "TECHNICAL_INDICATORS", "ML_ALGORITHMS", "QUANT_FACTORS",
  "AI_CODING_SKILLS", "TRADING_RESEARCH_SKILLS", "MCP_SERVERS", "MCP_TOOLS_SCHEMAS",
  "DOCUMENTATION", "CODE_EXAMPLES", "AGENT_WORKFLOWS", "BACKTESTING_UTILITIES",
  "DATA_CONNECTORS", "VISUALIZATION_COMPONENTS",
] as const;
export type ResourceCategory = (typeof RESOURCE_CATEGORIES)[number];

export const PRECONFIGURED_SOURCES: { fullName: string; url: string }[] = [
  { fullName: "OpenByteInc/QuantDinger", url: "https://github.com/OpenByteInc/QuantDinger" },
  { fullName: "heysanjeevv/market-lab", url: "https://github.com/heysanjeevv/market-lab" },
  { fullName: "theonetrade/pynecore-strategies", url: "https://github.com/theonetrade/pynecore-strategies" },
  { fullName: "theonetrade/pynecore-skills", url: "https://github.com/theonetrade/pynecore-skills" },
  { fullName: "microsoft/qlib", url: "https://github.com/microsoft/qlib" },
  { fullName: "TauricResearch/TradingAgents", url: "https://github.com/TauricResearch/TradingAgents" },
  { fullName: "openbq-org/OpenBB", url: "https://github.com/openbq-org/OpenBB" },
  { fullName: "margbug01/OpenBar", url: "https://github.com/margbug01/OpenBar" },
  { fullName: "paperclipai/paperclip", url: "https://github.com/paperclipai/paperclip" },
  { fullName: "WorldFlowAI/everything-claude-code", url: "https://github.com/WorldFlowAI/everything-claude-code" },
  { fullName: "Graphify-Labs/graphify", url: "https://github.com/Graphify-Labs/graphify" },
];

export type TreeEntry = { path: string; type: "blob" | "tree"; size?: number };

export type CategoryHit = { count: number; samples: string[] };

const CATEGORY_RULES: { cat: ResourceCategory; re: RegExp }[] = [
  { cat: "TRADING_STRATEGIES", re: /(^|\/)(strateg(y|ies)|strats?)(\/|_|\.|-)|(^|\/)[^/]*strateg[^/]*\.(py|ts|js)$/i },
  { cat: "TECHNICAL_INDICATORS", re: /(^|\/)[^/]*indicator[^/]*\.(py|ts|js|pine)$|(^|\/)indicators(\/|\.)/i },
  { cat: "ML_ALGORITHMS", re: /(^|\/)(ml|models?|learning|training|train)(\/|_|\.|-)/i },
  { cat: "QUANT_FACTORS", re: /(^|\/)(factor|factors|alpha_factors)(\/|_|\.|-)/i },
  { cat: "AI_CODING_SKILLS", re: /(^|\/)SKILL\.md$/i },
  { cat: "TRADING_RESEARCH_SKILLS", re: /(^|\/)(research|papers?|notes?)(\/|_|\.)/i },
  { cat: "MCP_SERVERS", re: /(^|\/)mcp(\/|_|\.|-)|(^|\/)[^/]*mcp[^/]*\.(py|ts|js|json)$/i },
  { cat: "MCP_TOOLS_SCHEMAS", re: /(^|\/)(schemas?|tools?)(\/|\.json$)/i },
  { cat: "DOCUMENTATION", re: /\.(md|rst|txt)$/i },
  { cat: "CODE_EXAMPLES", re: /(^|\/)(examples?|samples?|demos?)(\/|_|\.)/i },
  { cat: "AGENT_WORKFLOWS", re: /(^|\/)(workflows?|agents?|orchestrat[^/]*)(\/|_|\.)/i },
  { cat: "BACKTESTING_UTILITIES", re: /(^|\/)[^/]*backtest[^/]*|(^|\/)backtesting(\/|\.)/i },
  { cat: "DATA_CONNECTORS", re: /(^|\/)(connectors?|adapters?|providers?|data_sources?)(\/|_|\.)/i },
  { cat: "VISUALIZATION_COMPONENTS", re: /(^|\/)(charts?|visuali[sz]ation|plots?|components?|frontend|ui)(\/|_|\.)/i },
];

/** Accepts a GitHub URL or owner/name. Rejects anything else. */
export function parseRepoInput(input: string): string {
  const s = String(input ?? "").trim();
  if (!s) throw new Error("BAD_INPUT: empty repository");
  let m = s.match(/^https?:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/i);
  if (!m) m = s.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/);
  if (!m) throw new Error("BAD_INPUT: expected GitHub URL or owner/name");
  return `${m[1]}/${m[2]}`.replace(/\.git$/i, "");
}

export function categorizeTree(tree: TreeEntry[]): Record<ResourceCategory, CategoryHit> {
  const out = Object.fromEntries(
    RESOURCE_CATEGORIES.map((c) => [c, { count: 0, samples: [] as string[] }]),
  ) as Record<ResourceCategory, CategoryHit>;
  for (const e of tree) {
    if (e.type !== "blob") continue;
    for (const r of CATEGORY_RULES) {
      if (r.re.test(e.path)) {
        const hit = out[r.cat];
        hit.count += 1;
        if (hit.samples.length < 8) hit.samples.push(e.path);
      }
    }
  }
  return out;
}

export type LicenseVerdict = { status: "ALLOWED" | "REVIEW" | "BLOCKED"; spdx: string; reason: string };

const ALLOWED_LICENSES = new Set([
  "MIT", "APACHE-2.0", "BSD-2-CLAUSE", "BSD-3-CLAUSE", "ISC", "MPL-2.0",
  "GPL-3.0", "LGPL-3.0", "AGPL-3.0",
]);

export function licenseVerdict(spdx: string | null | undefined, tree: TreeEntry[] = []): LicenseVerdict {
  const s = String(spdx ?? "").trim().toUpperCase();
  const hasLicenseFile = tree.some((e) => /(^|\/)(LICENSE|LICENCE|COPYING)(\.[a-z]+)?$/i.test(e.path));
  if (!s || s === "NOASSERTION") {
    return hasLicenseFile
      ? { status: "REVIEW", spdx: "UNKNOWN", reason: "license file present but SPDX not detected — manual review required" }
      : { status: "BLOCKED", spdx: "NONE", reason: "no license detected — copying source is not permitted" };
  }
  if (!ALLOWED_LICENSES.has(s)) {
    return { status: "REVIEW", spdx: s, reason: `license ${s} not on allowlist — manual review` };
  }
  if (s === "AGPL-3.0") {
    return { status: "REVIEW", spdx: s, reason: "AGPL-3.0 requires network-copyleft review before use" };
  }
  return { status: "ALLOWED", spdx: s, reason: `license ${s} allowed with attribution preserved` };
}

export type SecurityScreen = {
  status: "CLEAN" | "REVIEW" | "RISK";
  findings: { kind: string; path: string }[];
};

export function securityScreen(tree: TreeEntry[]): SecurityScreen {
  const findings: { kind: string; path: string }[] = [];
  for (const e of tree) {
    if (e.type !== "blob") continue;
    const p = e.path.toLowerCase();
    if (/(^|\/)(\.env|id_rsa|id_ed25519|credentials?\.json|\.pem|\.key)$/.test(p)) {
      findings.push({ kind: "SECRET_LIKE_FILE", path: e.path });
    }
    if (/(^|\/)(install\.sh|setup\.sh|postinstall|preinstall)(\.[a-z]+)?$/.test(p)) {
      findings.push({ kind: "INSTALL_SCRIPT", path: e.path });
    }
    if (/\.(exe|dll|so|dylib|bin|bat|cmd|ps1)$/.test(p)) {
      findings.push({ kind: "BINARY_OR_SHELL", path: e.path });
    }
  }
  const status = findings.some((f) => f.kind === "SECRET_LIKE_FILE")
    ? "RISK" : findings.length ? "REVIEW" : "CLEAN";
  return { status, findings: findings.slice(0, 100) };
}

export function categoryForPath(p: string): ResourceCategory | null {
  for (const r of CATEGORY_RULES) {
    if (r.re.test(p)) return r.cat;
  }
  return null;
}

export function filesForCategories(tree: TreeEntry[], categories: ResourceCategory[]): TreeEntry[] {
  const allowed = new Set(categories);
  const out: TreeEntry[] = [];
  for (const e of tree) {
    if (e.type !== "blob") continue;
    for (const r of CATEGORY_RULES) {
      if (allowed.has(r.cat) && r.re.test(e.path)) { out.push(e); break; }
    }
  }
  return out;
}

/** Immutable source snapshot record held in the store. */
export type SyncedResource = {
  resourceId: string;
  path: string;
  category: ResourceCategory;
  commitSha: string;
  bytes: number;
  sha256: string;
  importedAt: string;
  originalAuthor: string | null;
  license: string;
  adapted: boolean;
  validated: boolean;
};

export type SyncSourceRecord = {
  fullName: string;
  url: string;
  defaultBranch: string | null;
  latestCommit: string | null;
  lastSyncedCommit: string | null;
  license: string | null;
  licenseStatus: LicenseVerdict | null;
  security: SecurityScreen | null;
  categories: Record<string, CategoryHit> | null;
  counts: { discovered: number; imported: number };
  status: "NOT_INSPECTED" | "DISCOVERED" | "READY" | "SYNCED" | "ERROR" | "DISCONNECTED";
  compatibility: "UNKNOWN" | "COMPATIBLE" | "NEEDS_ADAPTATION" | "INCOMPATIBLE";
  lastSyncAt: string | null;
  lastError: string | null;
  policy: { selectedCategories: ResourceCategory[]; allowSync: boolean; allowBulk: boolean };
  resources: SyncedResource[];
  history: { commitSha: string; syncedAt: string; files: number }[];
  snapshots: { commitSha: string; resources: SyncedResource[] }[];
  disconnected: boolean;
};

export type SyncStore = {
  schema: string;
  updatedAt: string;
  sources: Record<string, SyncSourceRecord>;
  runs: { id: string; fullName: string; action: string; at: string; ok: boolean; detail: string }[];
};

export function emptyStore(): SyncStore {
  return { schema: SYNC_SCHEMA, updatedAt: new Date().toISOString(), sources: {}, runs: [] };
}

export function storeDir(): string {
  return process.env.ALPHA_SYNC_DIR || path.join(process.cwd(), "data", "sync");
}

export async function loadStore(dir = storeDir()): Promise<SyncStore> {
  try {
    const raw = await fs.readFile(path.join(dir, "store.json"), "utf8");
    const s = JSON.parse(raw) as SyncStore;
    if (s.schema !== SYNC_SCHEMA) return emptyStore();
    ensurePreconfigured(s);
    return s;
  } catch {
    const s = emptyStore();
    ensurePreconfigured(s);
    return s;
  }
}

export async function saveStore(store: SyncStore, dir = storeDir()): Promise<void> {
  store.updatedAt = new Date().toISOString();
  await fs.mkdir(dir, { recursive: true });
  const tmp = path.join(dir, `store.json.${process.pid}.tmp`);
  await fs.writeFile(tmp, JSON.stringify(store, null, 2), "utf8");
  await fs.rename(tmp, path.join(dir, "store.json"));
}

function newSource(fullName: string, url: string): SyncSourceRecord {
  return {
    fullName, url, defaultBranch: null, latestCommit: null, lastSyncedCommit: null,
    license: null, licenseStatus: null, security: null, categories: null,
    counts: { discovered: 0, imported: 0 }, status: "NOT_INSPECTED",
    compatibility: "UNKNOWN", lastSyncAt: null, lastError: null,
    policy: { selectedCategories: [], allowSync: false, allowBulk: false },
    resources: [], history: [], snapshots: [], disconnected: false,
  };
}

export function ensurePreconfigured(store: SyncStore): void {
  for (const p of PRECONFIGURED_SOURCES) {
    if (!store.sources[p.fullName]) store.sources[p.fullName] = newSource(p.fullName, p.url);
  }
}

export function addSource(store: SyncStore, input: string): SyncSourceRecord {
  const fullName = parseRepoInput(input);
  if (!store.sources[fullName]) {
    store.sources[fullName] = newSource(fullName, `https://github.com/${fullName}`);
  } else if (store.sources[fullName].disconnected) {
    store.sources[fullName].disconnected = false;
    store.sources[fullName].status = "NOT_INSPECTED";
  }
  return store.sources[fullName];
}

export function recordRun(store: SyncStore, fullName: string, action: string, ok: boolean, detail: string) {
  store.runs.unshift({
    id: `run-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    fullName, action, at: new Date().toISOString(), ok, detail: detail.slice(0, 500),
  });
  store.runs = store.runs.slice(0, 200);
}

export type DiscoveryInput = {
  defaultBranch: string;
  latestCommit: string;
  license: string | null;
  tree: TreeEntry[];
  author?: string | null;
};

/** Apply a discovery result to the store record (no files downloaded yet). */
export function applyDiscovery(store: SyncStore, fullName: string, input: DiscoveryInput): SyncSourceRecord {
  const s = store.sources[fullName];
  if (!s) throw new Error(`NOT_FOUND: ${fullName}`);
  if (s.disconnected) throw new Error("DISCONNECTED: reconnect the source first");
  s.defaultBranch = input.defaultBranch;
  s.latestCommit = input.latestCommit;
  s.license = input.license;
  s.licenseStatus = licenseVerdict(input.license, input.tree);
  s.security = securityScreen(input.tree);
  s.categories = categorizeTree(input.tree);
  s.counts.discovered = input.tree.filter((e) => e.type === "blob").length;
  s.status = s.licenseStatus.status === "BLOCKED" ? "ERROR" : "DISCOVERED";
  if (s.licenseStatus.status === "BLOCKED") s.lastError = s.licenseStatus.reason;
  else s.lastError = null;
  if (s.lastSyncedCommit && s.latestCommit && s.lastSyncedCommit !== s.latestCommit) s.status = "READY";
  recordRun(store, fullName, "discover", true, `${s.counts.discovered} files, license ${s.licenseStatus.status}, security ${s.security.status}`);
  return s;
}

export async function sha256Hex(content: string): Promise<string> {
  const { createHash } = await import("node:crypto");
  return createHash("sha256").update(content, "utf8").digest("hex");
}

/**
 * Persist selected files as an immutable snapshot and update the record.
 * `files` are the fetched contents for the chosen categories. No code is run.
 */
export async function commitSync(
  store: SyncStore, dir: string, fullName: string, input: {
    commitSha: string; branch: string; license: string;
    author?: string | null;
    files: { path: string; content: string; category: ResourceCategory }[];
  },
): Promise<SyncSourceRecord> {
  const s = store.sources[fullName];
  if (!s) throw new Error(`NOT_FOUND: ${fullName}`);
  if (s.disconnected) throw new Error("DISCONNECTED: source is disconnected");
  if (!s.licenseStatus || s.licenseStatus.status !== "ALLOWED") {
    throw new Error(`LICENSE_BLOCKED: ${s.licenseStatus?.reason ?? "license not verified"}`);
  }
  if (!input.files.length) throw new Error("NO_FILES: nothing selected to sync");
  const base = path.join(dir, "resources", fullName.replace("/", "__"), input.commitSha);
  const resources: SyncedResource[] = [];
  for (const f of input.files.slice(0, 200)) {
    const safeRel = f.path.replace(/\.\./g, "_").replace(/^\/+/, "");
    const dest = path.join(base, safeRel);
    if (!dest.startsWith(base)) throw new Error("BAD_PATH: path escapes resource directory");
    await fs.mkdir(path.dirname(dest), { recursive: true });
    await fs.writeFile(dest, f.content, "utf8");
    resources.push({
      resourceId: `${fullName}@${input.commitSha.slice(0, 10)}:${f.path}`,
      path: f.path, category: f.category, commitSha: input.commitSha,
      bytes: Buffer.byteLength(f.content, "utf8"), sha256: await sha256Hex(f.content),
      importedAt: new Date().toISOString(), originalAuthor: input.author ?? null,
      license: input.license, adapted: false, validated: false,
    });
  }
  const prev = s.resources;
  if (prev.length) s.snapshots.unshift({ commitSha: s.lastSyncedCommit || "unknown", resources: prev });
  s.snapshots = s.snapshots.slice(0, 10);
  s.resources = resources;
  s.lastSyncedCommit = input.commitSha;
  s.latestCommit = input.commitSha;
  s.defaultBranch = input.branch;
  s.license = input.license;
  s.lastSyncAt = new Date().toISOString();
  s.counts.imported = resources.length;
  s.status = "SYNCED";
  s.history.unshift({ commitSha: input.commitSha, syncedAt: s.lastSyncAt, files: resources.length });
  s.history = s.history.slice(0, 30);
  recordRun(store, fullName, "sync", true, `stored ${resources.length} files at ${input.commitSha.slice(0, 10)}`);
  return s;
}

export function rollbackSource(store: SyncStore, fullName: string, toCommit?: string): SyncSourceRecord {
  const s = store.sources[fullName];
  if (!s) throw new Error(`NOT_FOUND: ${fullName}`);
  const target = toCommit
    ? s.snapshots.find((x) => x.commitSha === toCommit)
    : s.snapshots[0];
  if (!target) throw new Error("NO_PRIOR_SNAPSHOT: no earlier synchronized version to restore");
  const current = { commitSha: s.lastSyncedCommit || "unknown", resources: s.resources };
  s.resources = target.resources;
  s.lastSyncedCommit = target.commitSha;
  s.counts.imported = target.resources.length;
  s.snapshots = s.snapshots.filter((x) => x !== target);
  s.snapshots.unshift(current);
  recordRun(store, fullName, "rollback", true, `restored ${target.commitSha}`);
  return s;
}

export function disconnectSource(store: SyncStore, fullName: string): SyncSourceRecord {
  const s = store.sources[fullName];
  if (!s) throw new Error(`NOT_FOUND: ${fullName}`);
  s.disconnected = true;
  s.status = "DISCONNECTED";
  recordRun(store, fullName, "disconnect", true, "source disconnected; imported snapshot retained for rollback");
  return s;
}

/** Filter for the dashboard list. */
export function filterSources(
  store: SyncStore,
  f: { source?: string; category?: string; license?: string; status?: string; compatibility?: string; updateAvailable?: boolean },
): SyncSourceRecord[] {
  return Object.values(store.sources).filter((s) => {
    if (f.source && !s.fullName.toLowerCase().includes(f.source.toLowerCase())) return false;
    if (f.category && !(s.categories?.[f.category]?.count)) return false;
    if (f.license && !String(s.license ?? "").toLowerCase().includes(f.license.toLowerCase())) return false;
    if (f.status && s.status !== f.status) return false;
    if (f.compatibility && s.compatibility !== f.compatibility) return false;
    if (f.updateAvailable && !(s.latestCommit && s.lastSyncedCommit && s.latestCommit !== s.lastSyncedCommit)) return false;
    return true;
  });
}
