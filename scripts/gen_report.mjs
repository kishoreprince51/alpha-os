/* Project Alpha OS — Webpack/Node runtime fix report (docx generator).
 * Follows docx skill: R1 cover recipe (DM-1 palette), 3-section numbering,
 * TOC field, percentage-width tables, line 312, postcheck afterwards. */
import {
  Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell,
  ImageRun, PageBreak, Header, Footer, PageNumber, NumberFormat,
  AlignmentType, HeadingLevel, WidthType, BorderStyle, ShadingType,
  TableLayoutType, SectionType, TableOfContents, VerticalAlign,
} from "docx";
import fs from "fs";

/* ── Palette: DM-1 Deep Cyan (tech) ─────────────────────────────── */
const P = {
  bg: "162235", accent: "37DCF2",
  cover: { titleColor: "FFFFFF", subtitleColor: "B0B8C0", metaColor: "90989F", footerColor: "8894A6" },
  table: { headerBg: "1B6B7A", headerText: "FFFFFF", accentLine: "1B6B7A", innerLine: "C8DDE2", surface: "EDF3F5" },
  heading: "0F2233", body: "182430", secondary: "5A6B78",
};

const allNoBorders = {
  top: { style: BorderStyle.NONE }, bottom: { style: BorderStyle.NONE },
  left: { style: BorderStyle.NONE }, right: { style: BorderStyle.NONE },
  insideHorizontal: { style: BorderStyle.NONE }, insideVertical: { style: BorderStyle.NONE },
};
const noBorders = {
  top: { style: BorderStyle.NONE }, bottom: { style: BorderStyle.NONE },
  left: { style: BorderStyle.NONE }, right: { style: BorderStyle.NONE },
};

/* ── Cover helpers (design-system, English-width adapted) ───────── */
function splitTitleLinesEn(title, charsPerLine) {
  if (title.length <= charsPerLine) return [title];
  const words = title.split(" ");
  const lines = []; let cur = "";
  for (const w of words) {
    if ((cur + " " + w).trim().length > charsPerLine && cur) { lines.push(cur.trim()); cur = w; }
    else cur = (cur + " " + w).trim();
  }
  if (cur) lines.push(cur);
  if (lines.length > 1 && lines[lines.length - 1].length <= 4) {
    const last = lines.pop(); lines[lines.length - 1] += " " + last;
  }
  return lines;
}
function calcTitleLayoutEn(title, maxWidthTwips, preferredPt = 40, minPt = 24) {
  const charW = (pt) => pt * 11; // Times/Arial average English glyph ~0.55 em
  let titlePt = preferredPt, lines;
  while (titlePt >= minPt) {
    const cpl = Math.floor(maxWidthTwips / charW(titlePt));
    if (cpl < 4) { titlePt -= 2; continue; }
    lines = splitTitleLinesEn(title, cpl);
    if (lines.length <= 3) break;
    titlePt -= 2;
  }
  if (!lines || lines.length > 3) { lines = splitTitleLinesEn(title, Math.floor(maxWidthTwips / charW(minPt))); titlePt = minPt; }
  return { titlePt, titleLines: lines };
}
function calcCoverSpacing(prm) {
  const { titleLineCount = 1, titlePt = 36, hasSubtitle = false, hasEnglishLabel = false,
    metaLineCount = 0, fixedHeight = 800, pageHeight = 16838, marginTop = 0, marginBottom = 0 } = prm;
  const SAFETY = 1200;
  const usable = pageHeight - marginTop - marginBottom - SAFETY;
  const titleH = titleLineCount * (titlePt * 23 + 200);
  const subH = hasSubtitle ? (12 * 23 + 600) : 0;
  const enH = hasEnglishLabel ? (9 * 23 + 600) : 0;
  const metaH = metaLineCount * (10 * 23 + 100);
  const implicit = 3 * 300;
  const content = titleH + subH + enH + metaH + fixedHeight + implicit;
  const remaining = Math.max(usable - content, 400);
  const FOOTER_MIN = 800;
  const rawTop = Math.floor(remaining * 0.45), rawBottom = Math.floor(remaining * 0.45);
  const bottomSpacing = Math.max(rawBottom, FOOTER_MIN);
  const topSpacing = Math.max(rawTop - Math.max(0, FOOTER_MIN - rawBottom), 400);
  const midSpacing = Math.max(remaining - topSpacing - bottomSpacing, 0);
  return { topSpacing, midSpacing, bottomSpacing };
}

/* ── R1 cover (Pure Paragraph Left) ─────────────────────────────── */
function buildCoverR1(config) {
  const padL = 1200, padR = 800;
  const availableWidth = 11906 - padL - padR - 300;
  const { titlePt, titleLines } = calcTitleLayoutEn(config.title, availableWidth, 40, 24);
  const titleSize = titlePt * 2;
  const spacing = calcCoverSpacing({
    titleLineCount: titleLines.length, titlePt,
    hasSubtitle: !!config.subtitle, hasEnglishLabel: !!config.englishLabel,
    metaLineCount: (config.metaLines || []).length, fixedHeight: 400,
  });
  const accentLeft = { style: BorderStyle.SINGLE, size: 8, color: P.accent, space: 12 };
  const children = [];
  children.push(new Paragraph({ spacing: { before: spacing.topSpacing } }));
  if (config.englishLabel) {
    children.push(new Paragraph({
      indent: { left: padL, right: padR }, spacing: { after: 500 },
      border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: P.accent, space: 8 } },
      children: [new TextRun({ text: config.englishLabel.split("").join("  "), size: 18, color: P.accent, font: { ascii: "Arial", eastAsia: "SimHei" }, characterSpacing: 40 })],
    }));
  }
  for (let i = 0; i < titleLines.length; i++) {
    children.push(new Paragraph({
      indent: { left: padL },
      spacing: { after: i < titleLines.length - 1 ? 100 : 300, line: Math.ceil(titlePt * 23), lineRule: "atLeast" },
      children: [new TextRun({ text: titleLines[i], size: titleSize, bold: true, color: P.cover.titleColor, font: { eastAsia: "SimHei", ascii: "Arial" } })],
    }));
  }
  if (config.subtitle) {
    children.push(new Paragraph({
      indent: { left: padL }, spacing: { after: 800 },
      children: [new TextRun({ text: config.subtitle, size: 24, color: P.cover.subtitleColor, font: { eastAsia: "Microsoft YaHei", ascii: "Arial" } })],
    }));
  }
  for (const line of (config.metaLines || [])) {
    children.push(new Paragraph({
      indent: { left: padL + 200 }, spacing: { after: 80 },
      border: { left: accentLeft },
      children: [new TextRun({ text: line, size: 24, color: P.cover.metaColor, font: { eastAsia: "Microsoft YaHei", ascii: "Arial" } })],
    }));
  }
  children.push(new Paragraph({ spacing: { before: spacing.bottomSpacing } }));
  children.push(new Paragraph({
    indent: { left: padL, right: padR },
    border: { top: { style: BorderStyle.SINGLE, size: 2, color: P.accent, space: 8 } },
    spacing: { before: 200 },
    children: [
      new TextRun({ text: config.footerLeft || "", size: 16, color: P.cover.footerColor, font: { ascii: "Arial" } }),
      new TextRun({ text: "                                        " }),
      new TextRun({ text: config.footerRight || "", size: 16, color: P.cover.footerColor, font: { ascii: "Arial" } }),
    ],
  }));
  return [new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    layout: TableLayoutType.FIXED,
    borders: allNoBorders,
    rows: [new TableRow({
      height: { value: 16838, rule: "exact" },
      children: [new TableCell({
        shading: { type: ShadingType.CLEAR, fill: P.bg }, borders: noBorders,
        children,
      })],
    })],
  })];
}

/* ── Body element builders ──────────────────────────────────────── */
function h1(text) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_1,
    spacing: { before: 400, after: 160, line: 312 },
    children: [new TextRun({ text, bold: true, size: 32, color: P.heading, font: { ascii: "Arial", eastAsia: "SimHei" } })],
  });
}
function h2(text) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_2,
    spacing: { before: 280, after: 120, line: 312 },
    children: [new TextRun({ text, bold: true, size: 28, color: P.heading, font: { ascii: "Arial", eastAsia: "SimHei" } })],
  });
}
function p(runsOrText, opts = {}) {
  const runs = typeof runsOrText === "string"
    ? [new TextRun({ text: runsOrText, size: 24, color: P.body, font: { ascii: "Times New Roman", eastAsia: "SimSun" } })]
    : runsOrText;
  return new Paragraph({
    alignment: AlignmentType.JUSTIFIED,
    spacing: { after: 140, line: 312 },
    keepNext: opts.keepNext || undefined,
    children: runs,
  });
}
function r(text, o = {}) {
  return new TextRun({ text, size: o.size || 24, bold: o.bold, italics: o.italics, color: o.color || P.body,
    font: { ascii: o.mono ? "Courier New" : "Times New Roman", eastAsia: o.mono ? "Courier New" : "SimSun" } });
}
function codeBlock(lines) {
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: { ...allNoBorders, left: { style: BorderStyle.SINGLE, size: 10, color: P.table.accentLine } },
    rows: [new TableRow({
      cantSplit: false,
      children: [new TableCell({
        shading: { type: ShadingType.CLEAR, fill: "F4F7F8" },
        margins: { top: 100, bottom: 100, left: 160, right: 120 },
        children: lines.map((ln) => new Paragraph({
          spacing: { after: 0, line: 260 },
          children: [new TextRun({ text: ln === "" ? " " : ln, size: 17, color: "1E3A44", font: { ascii: "Courier New", eastAsia: "SimSun" } })],
        })),
      })],
    })],
  });
}
function tbl(headers, rows, widths) {
  const mkCell = (text, isHeader, w, i) => new TableCell({
    width: { size: w, type: WidthType.PERCENTAGE },
    shading: isHeader ? { type: ShadingType.CLEAR, fill: P.table.headerBg }
      : (i % 2 === 1 ? { type: ShadingType.CLEAR, fill: P.table.surface } : undefined),
    margins: { top: 70, bottom: 70, left: 110, right: 110 },
    verticalAlign: VerticalAlign.CENTER,
    children: [new Paragraph({
      spacing: { after: 0, line: 276 },
      children: [new TextRun({
        text, bold: isHeader, size: isHeader ? 20 : 19,
        color: isHeader ? P.table.headerText : P.body,
        font: { ascii: isHeader ? "Arial" : "Times New Roman", eastAsia: "SimSun" },
      })],
    })],
  });
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: {
      top: { style: BorderStyle.SINGLE, size: 6, color: P.table.accentLine },
      bottom: { style: BorderStyle.SINGLE, size: 6, color: P.table.accentLine },
      left: { style: BorderStyle.NONE }, right: { style: BorderStyle.NONE },
      insideHorizontal: { style: BorderStyle.SINGLE, size: 2, color: P.table.innerLine },
      insideVertical: { style: BorderStyle.NONE },
    },
    rows: [
      new TableRow({ tableHeader: true, cantSplit: true, children: headers.map((t, j) => mkCell(t, true, widths[j], 0)) }),
      ...rows.map((row, i) => new TableRow({ cantSplit: true, children: row.map((t, j) => mkCell(t, false, widths[j], i)) })),
    ],
  });
}
function caption(text) {
  return new Paragraph({
    alignment: AlignmentType.CENTER, spacing: { before: 80, after: 220 },
    children: [new TextRun({ text, size: 19, italics: true, color: P.secondary, font: { ascii: "Times New Roman", eastAsia: "SimSun" } })],
  });
}

/* ── Body content ───────────────────────────────────────────────── */
const body = [];

/* 1. Executive summary */
body.push(h1("1  Executive Summary"));
body.push(p([
  r("Project Alpha OS failed to start in Webpack development mode with "),
  r("Module not found: Can't resolve 'child_process'", { mono: true, size: 21 }),
  r(" raised from "), r("src/lib/engine.ts", { mono: true, size: 21 }),
  r(", reached through the import chain instrumentation -> office scheduler -> risk library -> engine. This report documents the root causes, the code changes applied, and the verification results."),
]));
body.push(p([
  r("The primary defect was architectural, not environmental: Next.js 16 compiles "), r("src/instrumentation.ts", { mono: true, size: 21 }),
  r(" for both the Node.js runtime and the Edge runtime, and because "), r("src/proxy.ts", { mono: true, size: 21 }),
  r(" is an Edge entry, the Edge compilation bundled the whole Node-only startup chain. The Edge compiler cannot resolve Node built-ins such as "),
  r("child_process", { mono: true, size: 21 }),
  r(", so the build failed and every route returned HTTP 500. The fix splits the Node-only startup into "),
  r("src/instrumentation-node.ts", { mono: true, size: 21 }),
  r(", loaded only inside a build-time-constant branch, following the pattern documented by Next.js."),
]));
body.push(p([
  r("All verifiable acceptance tests pass: Webpack dev compilation succeeds with zero module-resolution errors; the Python engine executes real subprocess work (health endpoint reports Python 3.12.16 with numpy, pandas and scikit-learn loaded from the live process); "),
  r("/api/auth/status", { mono: true, size: 21 }), r(", "), r("/api/auth/login", { mono: true, size: 21 }), r(", "), r("/api/office/state", { mono: true, size: 21 }),
  r(" and the dashboard all return 200; the autonomous scheduler starts exactly once per boot and survives hot reloads without duplicating; a 5-minute 20-second soak with periodic requests completed 16/16 samples at HTTP 200 with stable memory. A production Webpack build and a separate Turbopack control run also pass. "),
  r("Verification was executed on a Linux sandbox (Node 24); Windows-specific behaviour is analysed but marked unverified where it could not be executed here.", { italics: true }),
]));

/* 2. Problem statement */
body.push(h1("2  Problem Statement and Environment"));
body.push(h2("2.1  Reported failures"));
body.push(p([
  r("Three distinct failure signatures were reported from the Windows machine, in this order. First, under Turbopack, the dev server died with "),
  r("FATAL ERROR: Zone Allocation failed - process out of memory", { mono: true, size: 21 }),
  r(", followed by a server chunk-loading error on restart. Second, after switching to Webpack, compilation failed with the module resolution error below. Third, the same Edge-compilation defect also risked breaking any route touched by the proxy."),
]));
body.push(codeBlock([
  "./src/lib/engine.ts:7:1",
  "Module not found: Can't resolve 'child_process'",
  "",
  "  7 | import { execFile } from \"child_process\";",
  "",
  "Import trace for requested module:",
  "./src/lib/risklib.ts",
  "./src/lib/office/scheduler.ts",
  "./src/instrumentation.ts",
]));
body.push(p([
  r("The error is fatal to the whole dev server, not one page: once the instrumentation compilation fails, "),
  r("GET /login", { mono: true, size: 21 }), r(" and "), r("GET /api/auth/status", { mono: true, size: 21 }),
  r(" both returned HTTP 500 with an error page (verified by reproduction in section 5.1)."),
]));
body.push(h2("2.2  Environment"));
body.push(p("The target machine and the verification sandbox differ in operating system only; package versions are aligned at the application level. Tests in section 5 state explicitly which environment produced each result."));
body.push(caption("Table 1: Environment of the target machine and the verification sandbox"));
body.push(tbl(
  ["Component", "Target machine (user)", "Verification sandbox"],
  [
    ["OS / shell", "Windows, PowerShell 5.1", "Linux (Ubuntu-class), bash"],
    ["Node.js", "24.19.0", "v24.22.2"],
    ["Bun", "1.4.4", "1.3.14"],
    ["Next.js", "16.1.3", "16.1.3 (same lockfile)"],
    ["React / Prisma", "19.2.3 / 6.19.2", "19.x / 6.x (repo lockfile)"],
    ["Python", "detected by setup.ps1", "3.12.16 (numpy 2.1.3, pandas 2.2.3, sklearn 1.5.2)"],
    ["Bundler in scope", "Webpack dev (after Turbopack crash)", "Webpack dev + build, Turbopack control run"],
  ],
  [24, 38, 38],
));

/* 3. Root cause analysis */
body.push(h1("3  Root Cause Analysis"));
body.push(h2("3.1  RC-1: Node-only code reached the Edge compilation of instrumentation"));
body.push(p([
  r("Next.js compiles "), r("src/instrumentation.ts", { mono: true, size: 21 }),
  r(" twice: once for the Node.js server runtime and once for the Edge runtime. The Edge compilation only exists when the app has at least one other Edge entry - here "),
  r("src/proxy.ts", { mono: true, size: 21 }),
  r(", the authentication gate (the Next.js 16 successor of middleware), which runs on the Edge runtime by design. Next.js would skip the Edge instrumentation entry if it were the only Edge entry (next/dist/build/entries.js, instrumentation-only optimisation), but the proxy keeps the Edge compiler alive, so instrumentation is compiled for Edge as well."),
]));
body.push(p([
  r("The previous "), r("src/instrumentation.ts", { mono: true, size: 21 }),
  r(" already used dynamic imports inside "), r("register()", { mono: true, size: 21 }),
  r(" and guarded them with an early return: "),
  r("if (process.env.NEXT_RUNTIME !== \"nodejs\") return;", { mono: true, size: 21 }),
  r(" At runtime this guard is correct. At build time it is not: webpack does not eliminate statements that follow a conditional return, so the dynamic "),
  r("import()", { mono: true, size: 21 }),
  r(" calls are still recorded as dependencies and the entire chain - scheduler, risk library, engine, and therefore "),
  r("child_process", { mono: true, size: 21 }),
  r(" - is bundled into the Edge compilation. The Edge compiler resolves modules with browser-like rules and has no Node built-ins, so resolution fails."),
]));
body.push(p([
  r("Why the official pattern works: Next.js statically replaces "), r("process.env.NEXT_RUNTIME", { mono: true, size: 21 }),
  r(" per compilation through webpack DefinePlugin (next/dist/build/define-env.js: "),
  r("'process.env.NEXT_RUNTIME': isEdgeServer ? 'edge' : isNodeServer ? 'nodejs' : ''", { mono: true, size: 19 }),
  r("). A branch written as "),
  r("if (process.env.NEXT_RUNTIME === \"nodejs\") { await import(\"./instrumentation-node\") }", { mono: true, size: 21 }),
  r(" therefore folds to "), r("if (false)", { mono: true, size: 21 }),
  r(" during the Edge compilation, and webpack never follows the import. This is exactly the structure documented in the Next.js instrumentation reference, and it is what the fix implements."),
]));
body.push(h2("3.2  RC-2: V8 Zone Allocation crash under Turbopack"));
body.push(p([
  r("The "), r("Zone Allocation failed - process out of memory", { mono: true, size: 21 }),
  r(" signature is a hard abort inside V8's zone allocator, which serves the JavaScript parser/compiler inside the dev-server process - not the general JavaScript heap (that failure mode reports "),
  r("Reached heap limit", { mono: true, size: 21 }),
  r(" instead). The crash occurred under Turbopack, which is the default bundler of Next.js 16 for development. The evidence available points to a bundler-side memory condition on Windows rather than to application logic; the following application-side candidates were investigated and ruled out with code inspection plus runtime measurement:"),
]));
body.push(p([
  r("Repeated scheduler initialisation. ", { bold: true }),
  r("The scheduler is guarded twice: a global "), r("__alphaInstrumented", { mono: true, size: 21 }),
  r(" flag prevents re-running startup, and the scheduler instance itself is a "), r("globalThis", { mono: true, size: 21 }),
  r(" singleton with an in-flight overlap guard. Verification logged exactly one scheduler start per boot, and a hot-reload probe (editing a server module, then re-requesting endpoints) did not change that count."),
]));
body.push(p([
  r("Unbounded memory growth in the office layer. ", { bold: true }),
  r("The event bus keeps no event history (fire-and-forget to subscribers) and SSE subscribers unsubscribe both on request abort and stream cancel; the typing registry self-expires after 90 seconds; scheduler state and workflow checkpoints live in SQLite, not in process memory. The 5-minute soak (section 5.3) shows memory falling after an initial garbage collection and drifting by roughly 25 MB per 3.5 minutes of continuous module recompilation - normal dev-server behaviour, not a leak signature."),
]));
body.push(p([
  r("Engine subprocess load. ", { bold: true }),
  r("Python runs as a separate OS process per command with a 30-second default timeout and a 256 MB stdout cap; it cannot fragment the Node server's V8 zone. Node 24.19.0 itself shows no incompatibility with Webpack development mode (the sandbox runs the same major line, 24.22.2)."),
]));
body.push(p([
  r("Limitation, stated plainly: the crash could not be reproduced in the Linux sandbox, so this analysis cannot prove the exact Turbopack defect on Windows. What is verified is that (a) the application-side causes above are excluded, and (b) Webpack development mode - the configuration now shipped in "),
  r("start.ps1", { mono: true, size: 21 }),
  r(" - compiles and runs the full application stably, including a 5-minute soak. Webpack is therefore the supported startup path; Turbopack remains available as an opt-in for diagnosis."),
]));
body.push(h2("3.3  RC-3: Server chunk-loading error after the crash"));
body.push(p([
  r("The "), r("Cannot find module .../.next/server/chunks/...", { mono: true, size: 21 }),
  r(" errors that followed the crash are a secondary symptom: the hard abort left "), r(".next", { mono: true, size: 21 }),
  r(" with stale chunk references from a half-finished Turbopack build, and the restarted server then loaded inconsistent state. Switching bundlers also switches the on-disk build layout, so mixed remains are guaranteed to misbehave. The fix in "),
  r("start.ps1", { mono: true, size: 21 }),
  r(" records the bundler used in "), r(".next/.alpha-bundler", { mono: true, size: 21 }),
  r(" and cleans "), r(".next", { mono: true, size: 21 }),
  r(" whenever the previous build was not produced by Webpack, before starting the server."),
]));

/* 4. Changes */
body.push(h1("4  Changes Made"));
body.push(p("All changes are surgical: no feature, route, agent, database row or credential was removed or reset. The table lists every file touched; the subsections explain the intent."));
body.push(caption("Table 2: Files changed"));
body.push(tbl(
  ["File", "Change", "Purpose"],
  [
    ["src/instrumentation.ts", "Rewritten as an Edge-safe shim", "register() imports ./instrumentation-node only when NEXT_RUNTIME === nodejs, inside a constant-foldable branch"],
    ["src/instrumentation-node.ts", "New file", "All Node-only startup: owner bootstrap seeding and scheduler start, with the global duplicate-init guard"],
    ["src/lib/engine.ts", "node:child_process, node:path, import \"server-only\"", "Explicit Node built-in imports; build-time boundary that fails loudly if engine code is ever pulled into a client bundle"],
    ["src/app/api/**/route.ts (46 files)", "export const runtime = \"nodejs\"", "Makes the Node.js runtime contract explicit for every route using Prisma and/or the Python engine"],
    ["start.ps1", "bunx next dev --webpack -p 3000 + build-state step", "Verified startup command; cleans .next on bundler switch to prevent stale-chunk errors"],
    ["package.json", "dev:win and dev:webpack scripts", "npm-package-level entry points using --webpack"],
    ["download/alpha-windows-fix/start.ps1", "Synced with repo root copy", "Prevents a stale launcher from re-enabling Turbopack"],
  ],
  [24, 30, 46],
));
body.push(h2("4.1  Instrumentation architecture"));
body.push(p([
  r("The new "), r("src/instrumentation.ts", { mono: true, size: 21 }),
  r(" contains nothing but the runtime-checked dynamic import, so the Edge compilation of this file cannot reach any Node built-in. All previous behaviour - dev-owner seeding from "),
  r("ALPHA_DEV_PASSWORD", { mono: true, size: 21 }),
  r(", one-time bootstrap token printing, "), r("ALPHA_AUTONOMY=off", { mono: true, size: 21 }),
  r(" support, and scheduler startup - moved unchanged into "), r("src/instrumentation-node.ts", { mono: true, size: 21 }),
  r(", which still runs exactly once per server process thanks to the retained global guard. Duplicate scheduler initialisation during development reloads is prevented twice over: by that guard and by the scheduler's own globalThis singleton."),
]));
body.push(h2("4.2  Engine transport hardening"));
body.push(p([
  r("The engine now imports Node built-ins with explicit "), r("node:", { mono: true, size: 21 }),
  r(" prefixes and declares itself server-only. Next.js aliases the "), r("server-only", { mono: true, size: 21 }),
  r(" marker to a no-op for server compilations and to a throwing stub for client compilations, so any future attempt to import engine code from a browser bundle fails at build time with a clear message instead of an obscure resolver error. The security posture is unchanged: "),
  r("execFile", { mono: true, size: 21 }),
  r(" with an argument array (no shell interpolation), payload strictly over stdin, timeout and output caps preserved. No browser fallback was fabricated and the Python engine is fully intact."),
]));
body.push(h2("4.3  Route runtime contracts"));
body.push(p([
  r("App Router route handlers default to the Node.js runtime, and nothing in this project opted out; the explicit "),
  r("export const runtime = \"nodejs\"", { mono: true, size: 21 }),
  r(" on all 46 API routes documents the contract and protects against future config-level defaults. The Edge entry "),
  r("src/proxy.ts", { mono: true, size: 21 }),
  r(" is intentionally untouched: it uses only Web Crypto and edge-safe modules, which the successful Edge compilation confirms."),
]));

/* 5. Verification */
body.push(h1("5  Verification and Test Results"));
body.push(h2("5.1  Reproduction before the fix"));
body.push(p("The failure was reproduced in the sandbox before changing any code, confirming it is deterministic and not Windows-specific:"));
body.push(codeBlock([
  "$ next dev --webpack -p 3100   (before the fix)",
  "x ./src/lib/engine.ts:7:1",
  "  Module not found: Can't resolve 'child_process'",
  "  Import trace: risklib.ts <- office/scheduler.ts <- instrumentation.ts",
  "GET /login 500 in 12.3s (compile: 12.1s)",
  "GET /api/auth/status 500",
]));
body.push(p("After the fix, the same command produces a clean boot:"));
body.push(codeBlock([
  "$ next dev --webpack -p 3100   (after the fix)",
  "v Ready in 1734ms",
  "[auth] owner seeded from ALPHA_DEV_PASSWORD (dev convenience)",
  "[office] autonomous scheduler started (first tick in 27s)",
  "GET /login 200",
  "GET /api/auth/status 200 -> {\"ok\":true,\"data\":{\"ownerExists\":true,...}}",
]));
body.push(h2("5.2  Test matrix"));
body.push(p("Each required test was executed with the commands shown; results are quoted from the run logs. Tests that cannot be executed on Linux are explicitly marked unverified rather than assumed."));
body.push(caption("Table 3: Acceptance tests and results (Linux sandbox, webpack dev unless noted)"));
body.push(tbl(
  ["#", "Test", "Result", "Evidence"],
  [
    ["1", "bunx prisma generate", "PASS", "Generated Prisma Client v6.19.2 in 258 ms"],
    ["2", "Webpack dev compilation", "PASS", "Ready in 1.7 s, zero module-resolution errors"],
    ["3", "No child_process failure", "PASS", "Dev, production build and Edge (proxy) compilation all clean"],
    ["4", "Engine executes Python subprocess", "PASS", "/api/health reports engine version 1.0.0, python 3.12.16, numpy/pandas/sklearn from live process"],
    ["5", "/api/auth/status returns 200", "PASS", "{\"ok\":true,\"data\":{\"ownerExists\":true,\"authenticated\":false}}"],
    ["6", "/api/auth/login works", "PASS", "POST returns {\"ok\":true,\"data\":{\"login\":\"ok\"}} + session cookie; works again after server restart"],
    ["7", "/api/office/state returns 200", "PASS", "Full agent roster, phase CLOSED (correct for 21:17 IST)"],
    ["8", "Scheduler starts exactly once", "PASS", "Exactly 1 start line per boot across 3 boots; unchanged after HMR probe"],
    ["9", "Dashboard loads", "PASS", "GET / with session cookie: 200, server-rendered"],
    ["10", "5-minute stability", "PASS", "320 s soak, 16/16 samples HTTP 200 on /, /api/office/state, /api/auth/status; no crash"],
    ["11", "Turbopack control run", "PASS (sandbox)", "Ready in 1.1 s, same endpoints 200; Windows OOM non-recurrence unverifiable here"],
    ["12", "Production build (webpack)", "PASS", "Compiled successfully in 14.7 s; 36 pages generated; Edge proxy entry built"],
    ["13", "Type check", "PASS", "tsc --noEmit: 0 errors"],
    ["14", "start.ps1 on Windows PowerShell 5.1", "UNVERIFIED", "Script is PS 5.1-compatible (basic cmdlets only); needs the user's one run to confirm"],
  ],
  [5, 26, 16, 53],
));
body.push(h2("5.3  Memory stability soak"));
body.push(p("The dev server ran for 5 minutes 20 seconds while three endpoints were requested every 20 seconds and the next-server process RSS was sampled. All 16 samples returned HTTP 200. Memory peaked at 1.48 GB during first-compilation warm-up, dropped to 1.22 GB after V8 garbage collection, then drifted about 25 MB over the remaining window - consistent with dev-server module caches, not with a leak. The scheduler ticked every 30 seconds throughout, and no error lines appeared in the server log."));
const img = fs.readFileSync("/tmp/rss_soak.png");
body.push(new Paragraph({
  alignment: AlignmentType.CENTER, spacing: { before: 120, after: 40 }, keepNext: true,
  children: [new ImageRun({ data: img, transformation: { width: 580, height: 302 }, type: "png" })],
}));
body.push(caption("Figure 1: next-server resident memory during the 320-second soak (webpack dev mode, real samples)"));
body.push(h2("5.4  Turbopack control run"));
body.push(p([
  r("After cleaning "), r(".next", { mono: true, size: 21 }),
  r(", the default Turbopack dev server was started with the fixed source: Ready in 1.1 s, "),
  r("/login", { mono: true, size: 21 }), r(", "), r("/api/auth/status", { mono: true, size: 21 }), r(" and "), r("/api/office/state", { mono: true, size: 21 }),
  r(" all returned 200, and the scheduler started exactly once. This confirms the instrumentation fix also resolves the Edge-compilation failure under Turbopack. It does not speak to the Windows OOM crash, which could not be reproduced here."),
]));
body.push(h2("5.5  Verification limits"));
body.push(p([
  r("Three things remain unverified, deliberately listed: (1) the end-to-end "), r("start.ps1", { mono: true, size: 21 }),
  r(" flow on Windows PowerShell 5.1 - the script uses only PS 5.1-safe cmdlets and mirrors the previously delivered, user-confirmed setup.ps1 patterns, but it has not been executed on Windows from this sandbox; (2) non-recurrence of the Turbopack V8 crash on the user's machine; (3) the exact Turbopack defect behind that crash. None of these affect the Webpack startup path shipped as the default."),
]));

/* 6. Runbook */
body.push(h1("6  Windows Deployment Runbook"));
body.push(p([
  r("On the Windows machine, from the project root: run "), r(".\\setup.ps1", { mono: true, size: 21 }),
  r(" once if dependencies or credentials are missing, then start with "), r(".\\start.ps1", { mono: true, size: 21 }),
  r(". The launcher checks Bun, repairs a broken DATABASE_URL (with backup), verifies node_modules and the Prisma client, creates the db folder, runs the database healthcheck, reports owner presence, checks port 3000 - and now also manages build state and starts Webpack explicitly:"),
]));
body.push(codeBlock([
  "PS> .\\start.ps1",
  "==> Checking Bun                       (bun 1.4.4)",
  "==> Environment (.env)                 (DATABASE_URL ok)",
  "==> Dependencies                       (node_modules OK, prisma client present)",
  "==> Database                           (db\\custom.db present, dbConnect=ok, owner present)",
  "==> Build state (.next)                (bundler: webpack)",
  "==> Port 3000                          (free)",
  "  Login URL : http://localhost:3000/login",
  "  Password  : (printed from Goto.md)",
  "& bunx next dev --webpack -p 3000",
]));
body.push(p([
  r("The build-state step writes "), r(".next\\.alpha-bundler", { mono: true, size: 21 }),
  r(" containing "), r("webpack", { mono: true, size: 21 }),
  r(". On the next start, if that marker is absent or names another bundler (Turbopack remains, or a crashed run), "),
  r(".next", { mono: true, size: 21 }),
  r(" is removed first - this is the mitigation for the chunk-loading errors observed after the V8 crash. Existing data is never touched: the step only ever deletes build output. To try Turbopack manually for diagnosis, run "),
  r("bunx next dev -p 3000", { mono: true, size: 21 }),
  r(" and expect start.ps1 to clean .next on the following webpack start."),
]));

/* 7. Conclusions */
body.push(h1("7  Conclusions and Recommendations"));
body.push(p([
  r("The Webpack compilation failure had a single, provable root cause: Node-only startup code was statically reachable from the Edge compilation of "),
  r("instrumentation.ts", { mono: true, size: 21 }),
  r(", because an early-return guard cannot be dead-code-eliminated by webpack. The fix follows the Next.js-documented runtime-split pattern and additionally hardens the engine module with an explicit "),
  r("server-only", { mono: true, size: 21 }),
  r(" boundary. The V8 Zone Allocation crash is excluded from all application-side causes investigated and is mitigated operationally by shipping Webpack as the default bundler with automatic build-state cleanup; it remains an open Turbopack-on-Windows question that only the user's machine can answer."),
]));
body.push(p("Recommended next steps, in order: (1) run .\\start.ps1 on the Windows machine and confirm the printed login works at http://localhost:3000/login - this closes the one unverified test; (2) keep Webpack as the default startup path and treat Turbopack as diagnostic-only until a Next.js or Node update documents a fix for the Windows memory behaviour; (3) leave a 10-minute observation window on first boot, since the first compilation is the heaviest; (4) if a hard crash ever recurs, delete .next before the next start - start.ps1 now does this automatically when the bundler marker does not match."));

/* Appendix */
body.push(h1("Appendix A  Log Excerpts"));
body.push(p("Verbatim excerpts from the verification runs (sandbox, port 3100). Before the fix, webpack dev:"));
body.push(codeBlock([
  "x ./src/lib/engine.ts:7:1",
  "  Module not found: Can't resolve 'child_process'",
  "     7 | import { execFile } from \"child_process\";",
  "Import trace for requested module:",
  "./src/lib/risklib.ts",
  "./src/lib/office/scheduler.ts",
  "./src/instrumentation.ts",
  "GET /login 500 in 12.3s (compile: 12.1s, proxy.ts: 91ms, render: 92ms)",
]));
body.push(p("After the fix, fresh boot with login and engine verification:"));
body.push(codeBlock([
  "v Ready in 1706ms",
  "[office] autonomous scheduler started (first tick in 36s)",
  "POST /api/auth/login 200 in 253ms",
  "GET / 200 in 4.8s (compile: 4.5s, render: 331ms)",
  "GET /api/office/state 200 in 485ms",
  "GET /api/health 200 in 3.5s (render: 2.8s)",
  "  {\"status\":\"UP\",\"engine\":{\"version\":\"1.0.0\",\"python\":\"3.12.16\",",
  "   \"libs\":\"numpy 2.1.3, pandas 2.2.3, sklearn 1.5.2\"},",
  "   \"risk\":{\"tradingEnabled\":true,\"killSwitch\":false,\"capital\":1000000}}",
]));
body.push(p("Production build result:"));
body.push(codeBlock([
  "$ next build --webpack",
  "v Compiled successfully in 14.7s",
  "Generating static pages (36/36) using 1 worker ...",
  "Route (app) ... 36 routes listed, Proxy (Middleware) built",
]));

/* ── Assemble document ──────────────────────────────────────────── */
const pgSize = { width: 11906, height: 16838 };
const pgMargin = { top: 1440, bottom: 1440, left: 1701, right: 1417 };

const doc = new Document({
  creator: "Project Alpha OS Engineering",
  title: "Webpack Compilation and Node Runtime Fix Report",
  styles: {
    default: {
      document: {
        run: { font: { ascii: "Times New Roman", eastAsia: "SimSun" }, size: 24, color: P.body },
        paragraph: { spacing: { line: 312 } },
      },
      heading1: {
        run: { font: { ascii: "Arial", eastAsia: "SimHei" }, size: 32, bold: true, color: P.heading },
        paragraph: { spacing: { before: 400, after: 160, line: 312 }, outlineLevel: 0 },
      },
      heading2: {
        run: { font: { ascii: "Arial", eastAsia: "SimHei" }, size: 28, bold: true, color: P.heading },
        paragraph: { spacing: { before: 280, after: 120, line: 312 }, outlineLevel: 1 },
      },
    },
  },
  sections: [
    { /* Section 1: cover — margin 0, no footer */
      properties: { page: { size: pgSize, margin: { top: 0, bottom: 0, left: 0, right: 0 } } },
      children: buildCoverR1({
        title: "Webpack Compilation and Node Runtime Fix Report",
        subtitle: "Root causes, code changes, and verification results",
        englishLabel: "PROJECT ALPHA OS",
        metaLines: [
          "Project: Project Alpha OS - Next.js 16.1.3 / React 19 / Prisma 6",
          "Scope: instrumentation - engine transport - API routes - start.ps1",
          "Verified: Linux sandbox, Node 24 - target: Windows PowerShell 5.1",
          "Date: 11 November 2026",
        ],
        footerLeft: "Project Alpha OS Engineering",
        footerRight: "Technical Report",
      }),
    },
    { /* Section 2: TOC — own section, no page-number footer */
      properties: { type: SectionType.NEXT_PAGE, page: { size: pgSize, margin: pgMargin } },
      children: [
        new Paragraph({
          alignment: AlignmentType.CENTER, spacing: { before: 480, after: 360 },
          children: [new TextRun({ text: "Table of Contents", bold: true, size: 32, font: { eastAsia: "SimHei", ascii: "Arial" }, color: P.heading })],
        }),
        new TableOfContents("Table of Contents", { hyperlink: true, headingStyleRange: "1-2" }),
        new Paragraph({
          spacing: { before: 200 },
          children: [new TextRun({
            text: "Note: This Table of Contents is generated via field codes. To ensure page number accuracy after editing, please right-click the TOC and select \"Update Field.\"",
            italics: true, size: 18, color: "888888",
          })],
        }),
      ],
    },
    { /* Section 3: body — Arabic page numbers from 1 */
      properties: {
        type: SectionType.NEXT_PAGE,
        page: { size: pgSize, margin: pgMargin, pageNumbers: { start: 1, formatType: NumberFormat.DECIMAL } },
      },
      headers: {
        default: new Header({
          children: [new Paragraph({
            alignment: AlignmentType.RIGHT,
            border: { bottom: { style: BorderStyle.SINGLE, size: 4, color: P.table.innerLine } },
            children: [new TextRun({ text: "Project Alpha OS - Webpack and Node Runtime Fix Report", size: 16, color: "808080", font: { ascii: "Arial" } })],
          })],
        }),
      },
      footers: {
        default: new Footer({
          children: [new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [new TextRun({ children: [PageNumber.CURRENT], size: 18, color: "808080" })],
          })],
        }),
      },
      children: body,
    },
  ],
});

Packer.toBuffer(doc).then((buf) => {
  fs.writeFileSync("/home/z/my-project/download/Alpha-OS-Webpack-Node-Runtime-Fix-Report.docx", buf);
  console.log("written:", buf.length, "bytes");
});
