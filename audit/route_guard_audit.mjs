import fs from "node:fs";
import path from "node:path";

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.name === "route.ts") out.push(p);
  }
  return out;
}

const files = walk("src/app/api").sort();
const rows = files.map((f) => {
  const s = fs.readFileSync(f, "utf8");
  const verbs = [...s.matchAll(/export\s+async\s+function\s+(GET|POST|PUT|PATCH|DELETE)\s*\(/g)].map((m) => m[1]);
  const guard = /ownerGuard\(/.test(s)
    ? "ownerGuard"
    : /mcpAuthorized\(/.test(s)
      ? "mcpAuthorized"
      : /isSameOriginRequest\(/.test(s)
        ? "originOnly"
        : "NONE";
  return {
    path: f.split(path.sep).join("/").replace("src/app", "").replace(/\/route\.ts$/, ""),
    file: f.split(path.sep).join("/"),
    verbs: verbs.sort(),
    guard,
  };
});

const by = {};
for (const r of rows) by[r.guard] = (by[r.guard] ?? 0) + 1;
console.log(JSON.stringify({
  routes: rows.length,
  byGuard: by,
  noGuard: rows.filter((r) => r.guard === "NONE"),
  originOnly: rows.filter((r) => r.guard === "originOnly"),
}, null, 2));
