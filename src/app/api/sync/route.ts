/**
 * REPOSITORY & SKILLS SYNC API — owner-only.
 *
 * GET  → store state (preconfigured sources, sync records, runs, categories)
 * POST → actions: add_repo | discover | preview | policy | sync | update_check | rollback | disconnect
 *
 * Every action performs real work via the GitHub API (GITHUB_API_BASE override
 * supported for tests). Failures return the actual error; no success is
 * reported before the durable store is written.
 */
import { ownerGuard } from "@/lib/auth";
import { ok, fail, handleError, readJson } from "@/lib/api";
import { audit } from "@/lib/audit";
import {
  loadStore, saveStore, storeDir, addSource, applyDiscovery, commitSync,
  rollbackSource, disconnectSource, filterSources, filesForCategories,
  licenseVerdict, securityScreen, categorizeTree, categoryForPath, RESOURCE_CATEGORIES,
  PRECONFIGURED_SOURCES, type TreeEntry, type ResourceCategory, type SyncStore,
} from "@/lib/sync/repo_sync";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

function ghBase() { return (process.env.GITHUB_API_BASE || "https://api.github.com").replace(/\/+$/, ""); }
function ghToken() { const t = process.env.GITHUB_TOKEN; return t && t.trim() ? t.trim() : null; }

async function ghJson<T>(p: string, timeoutMs = 20_000): Promise<T> {
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "project-alpha-sync-hub",
    "X-GitHub-Api-Version": "2022-11-28",
  };
  const tok = ghToken();
  if (tok) headers.Authorization = `Bearer ${tok}`;
  const res = await fetch(`${ghBase()}${p}`, { headers, signal: AbortSignal.timeout(timeoutMs), cache: "no-store" });
  if (res.status === 404) throw new Error(`GITHUB_NOT_FOUND: ${p}`);
  if (res.status === 403) {
    const rem = res.headers.get("x-ratelimit-remaining");
    if (rem === "0") throw new Error("GITHUB_RATE_LIMIT: quota exhausted — set GITHUB_TOKEN");
  }
  if (!res.ok) throw new Error(`GITHUB_HTTP_${res.status}: ${(await res.text().catch(() => "")).slice(0, 180)}`);
  return (await res.json()) as T;
}

async function inspectRemote(fullName: string) {
  const repo = await ghJson<any>(`/repos/${fullName}`);
  const branch = repo.default_branch || "main";
  const br = await ghJson<any>(`/repos/${fullName}/branches/${encodeURIComponent(branch)}`);
  const latestCommit = String(br?.commit?.sha || "");
  const treeResp = await ghJson<{ tree: TreeEntry[] }>(`/repos/${fullName}/git/trees/${encodeURIComponent(latestCommit || branch)}?recursive=1`);
  const tree = (treeResp.tree || []).slice(0, 5000).map((e) => ({
    path: e.path, type: e.type, ...((e as any).size != null ? { size: (e as any).size } : {}),
  }));
  const owner = (repo?.owner?.login || fullName.split("/")[0]) as string;
  return { repo, branch, latestCommit, tree, author: owner };
}

async function fetchFileContent(fullName: string, commitSha: string, filePath: string): Promise<string | null> {
  try {
    const r = await ghJson<{ content?: string; encoding?: string }>(
      `/repos/${fullName}/contents/${encodeURIComponent(filePath).replace(/%2F/g, "/")}?ref=${encodeURIComponent(commitSha)}`,
    );
    if (r.content && r.encoding === "base64") return Buffer.from(r.content, "base64").toString("utf8");
    return null;
  } catch {
    return null;
  }
}

function summarize(store: SyncStore) {
  return {
    schema: store.schema,
    updatedAt: store.updatedAt,
    categories: RESOURCE_CATEGORIES,
    preconfigured: PRECONFIGURED_SOURCES.map((p) => p.fullName),
    runs: store.runs.slice(0, 50),
    sources: Object.values(store.sources).map((s) => ({
      fullName: s.fullName, url: s.url, defaultBranch: s.defaultBranch,
      latestCommit: s.latestCommit, lastSyncedCommit: s.lastSyncedCommit,
      license: s.license, licenseStatus: s.licenseStatus,
      security: s.security, categories: s.categories,
      counts: s.counts, status: s.status, compatibility: s.compatibility,
      lastSyncAt: s.lastSyncAt, lastError: s.lastError,
      policy: s.policy, disconnected: s.disconnected,
      resourcesCount: s.resources.length,
      snapshots: s.snapshots.length,
      updateAvailable: !!(s.latestCommit && s.lastSyncedCommit && s.latestCommit !== s.lastSyncedCommit),
    })),
  };
}

export async function GET(req: Request) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const store = await loadStore();
    const url = new URL(req.url);
    const f = {
      source: url.searchParams.get("source") || undefined,
      category: url.searchParams.get("category") || undefined,
      license: url.searchParams.get("license") || undefined,
      status: url.searchParams.get("status") || undefined,
      compatibility: url.searchParams.get("compatibility") || undefined,
      updateAvailable: url.searchParams.get("updateAvailable") === "1" ? true : undefined,
    };
    const all = summarize(store);
    const filtered = filterSources(store, f).map((s) => s.fullName);
    return ok({ ...all, filteredFullNames: filtered });
  } catch (e) {
    return handleError(e);
  }
}

export async function POST(req: Request) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const body = await readJson(req);
    const action = String(body.action || "");
    const store = await loadStore();

    if (action === "add_repo") {
      const input = String(body.repo || body.url || "");
      const s = addSource(store, input);
      await saveStore(store);
      await audit("USER", "SYNC_ADD_REPO", "SyncSource", s.fullName, `Repository source added: ${s.fullName}`);
      return ok({ source: s });
    }

    const fullNameRaw = String(body.fullName || body.repo || "");
    if (action && !["add_repo"].includes(action)) {
      const fullName = fullNameRaw;
      if (!fullName || !store.sources[fullName]) {
        if (action === "discover" || action === "preview") {
          // allow discovering a new repo directly
          if (fullName) addSource(store, fullName);
        }
      }
      const s = store.sources[fullName];
      if (!s) return fail("NOT_FOUND", `unknown source ${fullName}`, 404);

      switch (action) {
        case "discover": {
          const info = await inspectRemote(fullName);
          applyDiscovery(store, fullName, {
            defaultBranch: info.branch, latestCommit: info.latestCommit,
            license: info.repo?.license?.spdx_id ?? info.repo?.license?.key ?? null,
            tree: info.tree, author: info.author,
          });
          await saveStore(store);
          await audit("USER", "SYNC_DISCOVER", "SyncSource", fullName, `Discovered ${info.tree.length} entries at ${info.latestCommit.slice(0, 10)}`);
          return ok({ source: store.sources[fullName] });
        }
        case "preview": {
          const info = await inspectRemote(fullName);
          const cats = (Array.isArray(body.categories) ? body.categories : Object.keys(categorizeTree(info.tree)))
            .filter((c: string) => (RESOURCE_CATEGORIES as readonly string[]).includes(c)) as ResourceCategory[];
          const treeCats = categorizeTree(info.tree);
          const files = filesForCategories(info.tree, cats).slice(0, 200).map((e) => ({
            path: e.path, size: e.size ?? null, category: categoryForPath(e.path),
          }));
          return ok({
            fullName, branch: info.branch, latestCommit: info.latestCommit,
            license: licenseVerdict(info.repo?.license?.spdx_id ?? null, info.tree),
            security: securityScreen(info.tree), categories: treeCats,
            previewCount: files.length, files,
            note: "preview only — nothing was written to disk",
          });
        }
        case "policy": {
          const cats = (Array.isArray(body.categories) ? body.categories : [])
            .filter((c: string) => (RESOURCE_CATEGORIES as readonly string[]).includes(c)) as ResourceCategory[];
          s.policy.selectedCategories = cats;
          s.policy.allowSync = body.allowSync === true;
          s.policy.allowBulk = body.allowBulk === true;
          await saveStore(store);
          return ok({ source: s });
        }
        case "sync": {
          if (s.disconnected) return fail("DISCONNECTED", "reconnect the source first", 409);
          if (!s.licenseStatus || s.licenseStatus.status !== "ALLOWED") {
            return fail("LICENSE_BLOCKED", s.licenseStatus?.reason ?? "license not verified — run discover first", 409);
          }
          if (!s.policy.allowSync) return fail("POLICY_REQUIRED", "owner must enable sync policy for this source first", 409);
          const cats = (Array.isArray(body.categories) ? body.categories : s.policy.selectedCategories)
            .filter((c: string) => (RESOURCE_CATEGORIES as readonly string[]).includes(c)) as ResourceCategory[];
          if (!cats.length) return fail("NO_CATEGORIES", "select at least one resource category", 422);
          const info = await inspectRemote(fullName);
          const entries = filesForCategories(info.tree, cats)
            .filter((e) => (e.size ?? 0) <= 256 * 1024)
            .slice(0, 120);
          const files: { path: string; content: string; category: ResourceCategory }[] = [];
          for (const e of entries) {
            const content = await fetchFileContent(fullName, info.latestCommit, e.path);
            if (content == null) continue;
            const cat = cats.find((c) => filesForCategories([e], [c]).length > 0) ?? cats[0];
            files.push({ path: e.path, content, category: cat });
          }
          if (!files.length) return fail("NO_FILES", "no fetchable files in the selected categories", 422);
          await commitSync(store, storeDir(), fullName, {
            commitSha: info.latestCommit, branch: info.branch,
            license: String(s.licenseStatus.spdx), author: info.author, files,
          });
          await saveStore(store);
          await audit("USER", "SYNC_SYNC", "SyncSource", fullName, `Synchronized ${files.length} files at ${info.latestCommit.slice(0, 10)}`);
          return ok({ source: store.sources[fullName], imported: files.length, commitSha: info.latestCommit });
        }
        case "update_check": {
          const info = await inspectRemote(fullName);
          const have = new Set(s.resources.map((r) => r.path));
          const cats = s.policy.selectedCategories.length ? s.policy.selectedCategories :
            (Object.keys(categorizeTree(info.tree)) as ResourceCategory[]);
          const now = filesForCategories(info.tree, cats as ResourceCategory[]).map((e) => e.path);
          const added = now.filter((p) => !have.has(p)).slice(0, 100);
          const removed = [...have].filter((p) => !now.includes(p)).slice(0, 100);
          return ok({
            fullName, fromCommit: s.lastSyncedCommit, toCommit: info.latestCommit,
            changed: s.lastSyncedCommit !== info.latestCommit,
            added, removed,
            licenseBefore: s.license, licenseAfter: info.repo?.license?.spdx_id ?? null,
            licenseChanged: String(s.license ?? "") !== String(info.repo?.license?.spdx_id ?? ""),
            note: "change report only — not applied",
          });
        }
        case "rollback": {
          const r = rollbackSource(store, fullName, body.toCommit ? String(body.toCommit) : undefined);
          await saveStore(store);
          await audit("USER", "SYNC_ROLLBACK", "SyncSource", fullName, `Rolled back to ${r.lastSyncedCommit}`);
          return ok({ source: r });
        }
        case "disconnect": {
          const r = disconnectSource(store, fullName);
          await saveStore(store);
          await audit("USER", "SYNC_DISCONNECT", "SyncSource", fullName, "Source disconnected");
          return ok({ source: r });
        }
        default:
          return fail("BAD_INPUT", `unknown action ${action}`, 422);
      }
    }
    return fail("BAD_INPUT", "action must be add_repo | discover | preview | policy | sync | update_check | rollback | disconnect", 422);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (msg.startsWith("BAD_INPUT")) return fail("BAD_INPUT", msg, 422);
    if (msg.startsWith("NOT_FOUND")) return fail("NOT_FOUND", msg, 404);
    if (msg.startsWith("LICENSE_BLOCKED")) return fail("LICENSE_BLOCKED", msg, 409);
    return handleError(e);
  }
}

