#!/usr/bin/env python3
"""Insert `export const runtime = "nodejs";` after the import block of every
API route that doesn't already declare a runtime. Idempotent."""
import re
from pathlib import Path

ROUTES = sorted(Path("src/app/api").rglob("route.ts"))
changed, skipped = [], []

for f in ROUTES:
    text = f.read_text(encoding="utf-8")
    if re.search(r"^export const runtime", text, re.M):
        skipped.append(str(f))
        continue
    lines = text.split("\n")
    last_import_end = -1
    in_import = False
    for i, ln in enumerate(lines):
        if in_import:
            if re.search(r"\bfrom\s+[\"']", ln):
                in_import = False
                last_import_end = i
            continue
        if re.match(r"^import\s", ln):
            if re.search(r"\bfrom\s+[\"']", ln):
                last_import_end = i  # single-line import
            else:
                in_import = True  # multi-line import starts
    insert_at = last_import_end + 1
    if last_import_end == -1:
        insert_at = 0
    lines.insert(insert_at, "export const runtime = \"nodejs\"; // Prisma + Python engine require Node APIs")
    f.write_text("\n".join(lines), encoding="utf-8")
    changed.append(str(f))

print(f"changed: {len(changed)}  already-had-runtime: {len(skipped)}")
for c in changed:
    print("  +", c)
for s in skipped:
    print("  =", s)
