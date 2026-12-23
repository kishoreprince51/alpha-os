/**
 * GITHUB API CLIENT — read-only, rate-limit aware, server-only.
 * Unauthenticated by default (60 req/h); set GITHUB_TOKEN for 5000/h.
 * Optional GITHUB_API_BASE override lets tests run against a mock server —
 * the discovery/evaluation pipeline is exercised without touching GitHub.
 */
import "server-only";

const DEFAULT_BASE = "https://api.github.com";

function base(): string {
  return (process.env.GITHUB_API_BASE || DEFAULT_BASE).replace(/\/+$/, "");
}

function token(): string | null {
  const t = process.env.GITHUB_TOKEN;
  return t && t.trim() ? t.trim() : null;
}

export type GhResult<T> = { data: T; remaining: number | null };

async function gh<T>(path: string, timeoutMs = 15_000): Promise<GhResult<T>> {
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "project-alpha-skills-lab",
    "X-GitHub-Api-Version": "2022-11-28",
  };
  const tok = token();
  if (tok) headers.Authorization = `Bearer ${tok}`;
  const res = await fetch(`${base()}${path}`, { headers, signal: AbortSignal.timeout(timeoutMs) });
  const remainingRaw = res.headers.get("x-ratelimit-remaining");
  const remaining = remainingRaw != null ? Number(remainingRaw) : null;
  if (res.status === 403 && remaining === 0) {
    throw new Error("GITHUB_RATE_LIMIT: unauthenticated quota exhausted — set GITHUB_TOKEN or retry later");
  }
  if (res.status === 404) throw new Error(`GITHUB_NOT_FOUND: ${path}`);
  if (!res.ok) {
    const body = (await res.text().catch(() => "")).slice(0, 200);
    throw new Error(`GITHUB_HTTP_${res.status}: ${body}`);
  }
  return { data: (await res.json()) as T, remaining };
}

export type GhRepo = {
  full_name: string;
  html_url: string;
  description: string | null;
  stargazers_count: number;
  forks_count: number;
  open_issues_count: number;
  language: string | null;
  pushed_at: string | null;
  default_branch: string;
  license: { spdx_id: string; key: string } | null;
  topics?: string[];
  archived?: boolean;
};

export async function fetchRepo(fullName: string) {
  return gh<GhRepo>(`/repos/${fullName}`);
}

export type GhTreeEntry = { path: string; type: "blob" | "tree" };

/** Recursive tree listing (used for docs/tests/security-relevant files). */
export async function fetchTree(fullName: string, branch: string) {
  const r = await gh<{ tree: GhTreeEntry[] }>(`/repos/${fullName}/git/trees/${encodeURIComponent(branch)}?recursive=1`, 20_000);
  // keep evidence bounded: GitHub caps recursive trees at 100k entries / 7MB
  return r.data.tree.slice(0, 3000);
}

export async function fetchReadme(fullName: string) {
  const r = await gh<{ content?: string; encoding?: string }>(`/repos/${fullName}/readme`);
  if (r.data.content && r.data.encoding === "base64") {
    return Buffer.from(r.data.content, "base64").toString("utf8").slice(0, 24_000);
  }
  return "";
}

export type GhSearchItem = GhRepo & { id: number };

export async function searchRepos(query: string, perPage = 8) {
  const r = await gh<{ total_count: number; items: GhSearchItem[] }>(
    `/search/repositories?q=${encodeURIComponent(query)}&sort=stars&order=desc&per_page=${perPage}`,
  );
  return { items: r.data.items, remaining: r.remaining };
}

/** SKILL.md-style files (agent-installable skill manifests) anywhere in the tree. */
export function findSkillManifests(tree: GhTreeEntry[]): string[] {
  return tree.filter((e) => e.type === "blob" && /(^|\/)SKILL\.md$/i.test(e.path)).map((e) => e.path);
}

/** Lightweight, honest repo classification — the Discovery Agent's rubric. */
export function classifyRepo(repo: GhRepo, tree: GhTreeEntry[]): {
  classification: string;
  reason: string;
} {
  const paths = new Set(tree.map((e) => e.path.toLowerCase()));
  const has = (re: RegExp) => tree.some((e) => re.test(e.path.toLowerCase()));
  const skillManifests = findSkillManifests(tree);
  if (skillManifests.length) {
    return { classification: "SKILL_LIBRARY", reason: `${skillManifests.length} SKILL.md manifest(s) at ${skillManifests.slice(0, 2).join(", ")}` };
  }
  if (has(/(^|\/)(pyproject\.toml|setup\.py|package\.json|cargo\.toml|go\.mod)$/) && has(/(^|\/)(pypi|npm)/) === false) {
    // packaged library
    return { classification: "PACKAGE", reason: "ships an installable package manifest (pyproject/setup/package.json)" };
  }
  if (paths.size && !has(/\.(py|ts|js|rs|go|cpp|c|java)$/) && has(/\.(md|rst|txt)$/)) {
    return { classification: "DOCS", reason: "documentation-only repository (no source files)" };
  }
  if (has(/^examples?\//) && tree.length < 400) {
    return { classification: "EXAMPLE", reason: "primarily example/demo code" };
  }
  if (has(/\b(paper|arxiv)\b/i)) {
    return { classification: "RESEARCH", reason: "research-paper-oriented repository" };
  }
  if (repo.stargazers_count < 5 && new Date(repo.pushed_at ?? 0).getTime() < Date.now() - 2 * 365 * 24 * 3600 * 1000) {
    return { classification: "REJECTED", reason: "dormant (<5 stars, no push in 2 years)" };
  }
  return { classification: "SOURCE_CODE", reason: "general source-code repository" };
}

/** Dependency-manifest security screen (evidence for the evaluation agent).
 *  Flags install-time script hooks — a well-known supply-chain risk vector. */
export function screenTreeSecurity(tree: GhTreeEntry[]): {
  installScripts: string[];
  riskyFilePatterns: string[];
} {
  const installScripts: string[] = [];
  const riskyFilePatterns: string[] = [];
  for (const e of tree) {
    const p = e.path.toLowerCase();
    if (/(^|\/)(package\.json|pyproject\.toml|setup\.py)$/.test(p)) installScripts.push(e.path);
    if (/(^|\/)(\.github\/workflows\/.*\.ya?ml)$/.test(p) && /curl[^|]*\|\s*(ba)?sh|wget[^|]*\|\s*(ba)?sh/.test(p)) {
      riskyFilePatterns.push(`${e.path} (possible curl|shell pattern in workflow name — needs content review)`);
    }
    if (/(^|\/)(\.env|id_rsa|\.pem|credentials\.json)$/.test(p)) riskyFilePatterns.push(`${e.path} (secret-like file committed)`);
  }
  return { installScripts, riskyFilePatterns };
}
