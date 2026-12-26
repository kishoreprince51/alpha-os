import "server-only";
import path from "node:path";
import zlib from "node:zlib";

/**
 * Safe local document extraction for the knowledge ingestion pipeline.
 * Supported: PDF (text layer), DOCX, XLSX, CSV, HTML, Markdown, TXT.
 * No external services or paid APIs are used. Extraction failures are
 * reported explicitly — nothing is fabricated and scanned PDFs are flagged
 * as needing OCR instead of being silently indexed as empty text.
 */

export const SUPPORTED_UPLOAD_EXTENSIONS = [
  ".pdf", ".docx", ".xlsx", ".csv", ".md", ".markdown", ".txt", ".html", ".htm",
] as const;

export type ExtractedPage = { pageNo: number | null; section?: string | null; text: string };

export type ExtractResult =
  | { ok: true; format: string; title?: string; pages: ExtractedPage[]; text: string; pageCount: number; needsOcr: false }
  | { ok: false; code: string; error: string; needsOcr?: boolean; format?: string };

export function maxUploadBytes(): number {
  const n = Number(process.env.ALPHA_MAX_UPLOAD_BYTES);
  return Number.isFinite(n) && n >= 1024 ? Math.min(n, 200 * 1024 * 1024) : 50 * 1024 * 1024;
}

export function safeUploadFilename(name: string): string {
  // Basename only, strip path separators and control chars; never trust client path.
  const base = path.basename(String(name ?? "").replace(/\\/g, "/"));
  const cleaned = base.replace(/[\u0000-\u001F<>:"|?*]/g, "_").replace(/^\.+/, "").slice(0, 180);
  return cleaned || "upload";
}

function decodeXmlEntities(s: string): string {
  return s
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, "\"").replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)));
}

function decodeHtmlEntities(s: string): string {
  return decodeXmlEntities(s)
    .replace(/&nbsp;/g, " ").replace(/&ndash;/g, "-").replace(/&mdash;/g, "—")
    .replace(/&rsquo;/g, "'").replace(/&lsquo;/g, "'").replace(/&ldquo;/g, "\"").replace(/&rdquo;/g, "\"");
}

function cleanText(raw: string): string {
  return String(raw ?? "")
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/* ─────────────────────────── plain text / markdown ─────────────────────────── */

function extractMarkdownOrText(buf: Buffer): ExtractResult {
  const text = cleanText(buf.toString("utf8"));
  if (!text) return { ok: false, code: "EMPTY_CONTENT", error: "File contains no readable text" };
  const titleMatch = text.match(/^#\s+(.{1,160})$/m);
  return { ok: true, format: "text", title: titleMatch?.[1]?.trim(), pages: [{ pageNo: 1, text }], text, pageCount: 1, needsOcr: false };
}

/* ─────────────────────────── HTML ─────────────────────────── */

function extractHtml(buf: Buffer): ExtractResult {
  const raw = buf.toString("utf8");
  const titleMatch = raw.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? cleanText(decodeHtmlEntities(titleMatch[1].replace(/<[^>]+>/g, ""))).slice(0, 200) : undefined;
  let s = raw.replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ");
  s = s.replace(/<\/(p|div|section|article|header|footer|li|h1|h2|h3|h4|h5|h6|tr|br)>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<li[^>]*>/gi, "- ")
    .replace(/<[^>]+>/g, " ");
  const text = cleanText(decodeHtmlEntities(s));
  if (!text) return { ok: false, code: "EMPTY_CONTENT", error: "HTML contains no readable text" };
  return { ok: true, format: "html", title, pages: [{ pageNo: 1, text }], text, pageCount: 1, needsOcr: false };
}

/* ─────────────────────────── CSV ─────────────────────────── */

function parseCsvRows(input: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;
  const s = input.replace(/\r\n?/g, "\n");
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (inQuotes) {
      if (ch === "\"") {
        if (s[i + 1] === "\"") { cell += "\""; i++; }
        else inQuotes = false;
      } else cell += ch;
    } else if (ch === "\"") inQuotes = true;
    else if (ch === ",") { row.push(cell.trim()); cell = ""; }
    else if (ch === "\n") { row.push(cell.trim()); cell = ""; if (row.some((c) => c !== "")) rows.push(row); row = []; }
    else cell += ch;
  }
  if (cell !== "" || row.length) { row.push(cell.trim()); if (row.some((c) => c !== "")) rows.push(row); }
  return rows.slice(0, 50_000);
}

function extractCsv(buf: Buffer): ExtractResult {
  const rows = parseCsvRows(buf.toString("utf8"));
  if (!rows.length) return { ok: false, code: "EMPTY_CONTENT", error: "CSV contains no rows" };
  const header = rows[0];
  const lines: string[] = [];
  lines.push(header.join(" | "));
  for (let r = 1; r < rows.length; r++) {
    const cells = rows[r];
    const pairs = cells.map((c, i) => `${header[i] || `column_${i + 1}`}: ${c}`).filter((x) => !x.endsWith(": "));
    lines.push(pairs.join(" | "));
  }
  const text = cleanText(lines.join("\n"));
  if (!text) return { ok: false, code: "EMPTY_CONTENT", error: "CSV contains no readable text" };
  return { ok: true, format: "csv", pages: [{ pageNo: 1, section: "CSV", text }], text, pageCount: 1, needsOcr: false };
}

/* ─────────────────────────── ZIP (DOCX / XLSX container) ─────────────────────────── */

const MAX_ZIP_ENTRIES = 2000;
const MAX_ZIP_ENTRY_BYTES = 40 * 1024 * 1024;
const MAX_ZIP_TOTAL_BYTES = 120 * 1024 * 1024;

export function readZip(buf: Buffer): { ok: true; entries: Map<string, Buffer> } | { ok: false; error: string } {
  try {
    // Locate End Of Central Directory record (signature 0x06054b50).
    let eocd = -1;
    const min = Math.max(0, buf.length - 65557);
    for (let i = buf.length - 22; i >= min; i--) {
      if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) return { ok: false, error: "ZIP_EOCD_NOT_FOUND" };
    const totalEntries = buf.readUInt16LE(eocd + 10);
    const cdSize = buf.readUInt32LE(eocd + 12);
    const cdOffset = buf.readUInt32LE(eocd + 16);
    if (totalEntries > MAX_ZIP_ENTRIES) return { ok: false, error: "ZIP_TOO_MANY_ENTRIES" };
    if (cdOffset + cdSize > buf.length) return { ok: false, error: "ZIP_CORRUPT_DIRECTORY" };
    const entries = new Map<string, Buffer>();
    let ptr = cdOffset;
    let total = 0;
    for (let n = 0; n < totalEntries; n++) {
      if (ptr + 46 > buf.length || buf.readUInt32LE(ptr) !== 0x02014b50) return { ok: false, error: "ZIP_CORRUPT_ENTRY" };
      const method = buf.readUInt16LE(ptr + 10);
      const compSize = buf.readUInt32LE(ptr + 20);
      const uncompSize = buf.readUInt32LE(ptr + 24);
      const nameLen = buf.readUInt16LE(ptr + 28);
      const extraLen = buf.readUInt16LE(ptr + 30);
      const commentLen = buf.readUInt16LE(ptr + 32);
      const localOffset = buf.readUInt32LE(ptr + 42);
      const name = buf.subarray(ptr + 46, ptr + 46 + nameLen).toString("utf8");
      ptr += 46 + nameLen + extraLen + commentLen;
      if (name.endsWith("/")) continue;
      if (uncompSize > MAX_ZIP_ENTRY_BYTES) return { ok: false, error: "ZIP_ENTRY_TOO_LARGE" };
      if (localOffset + 30 > buf.length || buf.readUInt32LE(localOffset) !== 0x04034b50) return { ok: false, error: "ZIP_CORRUPT_LOCAL_HEADER" };
      const lNameLen = buf.readUInt16LE(localOffset + 26);
      const lExtraLen = buf.readUInt16LE(localOffset + 28);
      const dataStart = localOffset + 30 + lNameLen + lExtraLen;
      const dataEnd = dataStart + compSize;
      if (dataEnd > buf.length) return { ok: false, error: "ZIP_TRUNCATED" };
      const raw = buf.subarray(dataStart, dataEnd);
      let content: Buffer;
      if (method === 0) content = Buffer.from(raw);
      else if (method === 8) content = zlib.inflateRawSync(raw, { maxOutputLength: MAX_ZIP_ENTRY_BYTES });
      else return { ok: false, error: `ZIP_UNSUPPORTED_METHOD_${method}` };
      total += content.length;
      if (total > MAX_ZIP_TOTAL_BYTES) return { ok: false, error: "ZIP_TOTAL_TOO_LARGE" };
      entries.set(name, content);
    }
    return { ok: true, entries };
  } catch (e) {
    return { ok: false, error: `ZIP_READ_FAILED: ${String((e as Error)?.message ?? e).slice(0, 120)}` };
  }
}

function extractDocx(buf: Buffer): ExtractResult {
  const zip = readZip(buf);
  if (!zip.ok) return { ok: false, code: "CORRUPT_DOCX", error: zip.error };
  const xmlBuf = zip.entries.get("word/document.xml") ?? zip.entries.get("word/document2.xml");
  if (!xmlBuf) return { ok: false, code: "CORRUPT_DOCX", error: "word/document.xml missing" };
  const xml = xmlBuf.toString("utf8");
  const paragraphs = xml.split(/<\/w:p>/i);
  const lines: string[] = [];
  let currentSection: string | null = null;
  const pages: ExtractedPage[] = [];
  for (const p of paragraphs) {
    const pieces: string[] = [];
    const re = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\s*\/>|<w:br\s*\/>/gi;
    let m: RegExpExecArray | null;
    while ((m = re.exec(p))) {
      if (m[0].toLowerCase().startsWith("<w:tab")) pieces.push("\t");
      else if (m[0].toLowerCase().startsWith("<w:br")) pieces.push("\n");
      else pieces.push(decodeXmlEntities(m[1] ?? ""));
    }
    const line = pieces.join("").trim();
    if (!line) continue;
    if (/Heading|Title/i.test(p)) currentSection = line.slice(0, 120);
    lines.push(line);
    // Word page breaks (<w:br w:type="page"/> or lastRenderedPageBreak) start a new logical page.
    if (/w:type="page"|lastRenderedPageBreak/i.test(p)) {
      const text = cleanText(lines.splice(0).join("\n"));
      if (text) pages.push({ pageNo: pages.length + 1, section: currentSection, text });
    }
  }
  const tail = cleanText(lines.join("\n"));
  if (tail) pages.push({ pageNo: pages.length + 1, section: currentSection, text: tail });
  if (!pages.length) return { ok: false, code: "EMPTY_CONTENT", error: "DOCX contains no readable text" };
  const text = cleanText(pages.map((p) => p.text).join("\n\n"));
  return { ok: true, format: "docx", pages, text, pageCount: pages.length, needsOcr: false };
}

function columnToIndex(ref: string): number {
  const letters = (ref.match(/^[A-Z]+/i)?.[0] ?? "A").toUpperCase();
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return Math.max(0, n - 1);
}

function extractXlsx(buf: Buffer): ExtractResult {
  const zip = readZip(buf);
  if (!zip.ok) return { ok: false, code: "CORRUPT_XLSX", error: zip.error };
  // Shared strings
  const shared: string[] = [];
  const sharedBuf = zip.entries.get("xl/sharedStrings.xml");
  if (sharedBuf) {
    const xml = sharedBuf.toString("utf8");
    for (const si of xml.split(/<si>/i).slice(1)) {
      const texts: string[] = [];
      const re = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/gi;
      let m: RegExpExecArray | null;
      while ((m = re.exec(si))) texts.push(decodeXmlEntities(m[1] ?? ""));
      shared.push(texts.join(""));
    }
  }
  // Sheet names from workbook.xml (best effort)
  const sheetNames: string[] = [];
  const wbBuf = zip.entries.get("xl/workbook.xml");
  if (wbBuf) {
    const re = /<sheet\b[^>]*\bname="([^"]+)"/gi;
    let m: RegExpExecArray | null;
    while ((m = re.exec(wbBuf.toString("utf8")))) sheetNames.push(decodeXmlEntities(m[1]));
  }
  const sheetPaths = [...zip.entries.keys()]
    .filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k))
    .sort((a, b) => Number(a.match(/sheet(\d+)/i)?.[1] ?? 0) - Number(b.match(/sheet(\d+)/i)?.[1] ?? 0));
  if (!sheetPaths.length) return { ok: false, code: "CORRUPT_XLSX", error: "No worksheets found" };
  const pages: ExtractedPage[] = [];
  for (let si = 0; si < sheetPaths.length; si++) {
    const xml = zip.entries.get(sheetPaths[si])!.toString("utf8");
    const rows: string[][] = [];
    const rowRe = /<row\b[^>]*>([\s\S]*?)<\/row>/gi;
    let rm: RegExpExecArray | null;
    while ((rm = rowRe.exec(xml))) {
      const cells: string[] = [];
      const cellRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/gi;
      let cm: RegExpExecArray | null;
      while ((cm = cellRe.exec(rm[1]))) {
        const attrs = cm[1] ?? "";
        const body = cm[2] ?? "";
        const ref = attrs.match(/\br="([A-Z]+\d+)"/i)?.[1] ?? "";
        const type = attrs.match(/\bt="([^"]+)"/i)?.[1] ?? "";
        const idx = ref ? columnToIndex(ref) : cells.length;
        let val = "";
        if (type === "s") {
          const v = body.match(/<v>([\s\S]*?)<\/v>/i)?.[1] ?? "";
          val = shared[Number(v)] ?? "";
        } else if (type === "inlineStr") {
          val = [...body.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/gi)].map((m) => decodeXmlEntities(m[1])).join("");
        } else if (type === "b") {
          val = (body.match(/<v>([\s\S]*?)<\/v>/i)?.[1] === "1") ? "TRUE" : "FALSE";
        } else {
          val = decodeXmlEntities(body.match(/<v>([\s\S]*?)<\/v>/i)?.[1] ?? "");
        }
        while (cells.length < idx) cells.push("");
        cells[idx] = cleanText(val).replace(/\n/g, " ");
      }
      if (cells.some((c) => c !== "")) rows.push(cells);
    }
    if (!rows.length) continue;
    const header = rows[0];
    const lines: string[] = [header.join(" | ")];
    for (let r = 1; r < rows.length; r++) {
      lines.push(rows[r].map((c, i) => `${header[i] || `column_${i + 1}`}: ${c}`).filter((x) => !x.endsWith(": ")).join(" | "));
    }
    const text = cleanText(lines.join("\n"));
    if (text) pages.push({ pageNo: si + 1, section: sheetNames[si] ?? `Sheet${si + 1}`, text });
  }
  if (!pages.length) return { ok: false, code: "EMPTY_CONTENT", error: "XLSX contains no readable cells" };
  const text = cleanText(pages.map((p) => p.text).join("\n\n"));
  return { ok: true, format: "xlsx", pages, text, pageCount: pages.length, needsOcr: false };
}

/* ─────────────────────────── PDF (text layer only) ─────────────────────────── */

function decodePdfString(raw: string): string {
  let out = "";
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch !== "\\") { out += ch; continue; }
    const next = raw[++i];
    if (next === undefined) break;
    if (next === "n") out += "\n";
    else if (next === "r") out += "\r";
    else if (next === "t") out += "\t";
    else if (next === "b") out += "\b";
    else if (next === "f") out += "\f";
    else if (next === "(" || next === ")" || next === "\\") out += next;
    else if (next === "\r" || next === "\n") { /* continuation */ }
    else if (/[0-7]/.test(next)) {
      let oct = next;
      for (let k = 0; k < 2 && /[0-7]/.test(raw[i + 1] ?? ""); k++) oct += raw[++i];
      out += String.fromCharCode(parseInt(oct, 8));
    } else out += next;
  }
  return out;
}

function decodePdfHex(hex: string): string {
  const clean = hex.replace(/\s+/g, "");
  const bytes: number[] = [];
  for (let i = 0; i + 1 < clean.length; i += 2) {
    const n = parseInt(clean.slice(i, i + 2), 16);
    if (Number.isFinite(n)) bytes.push(n);
  }
  // Heuristic: UTF-16BE BOM
  if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    let s = "";
    for (let i = 2; i + 1 < bytes.length; i += 2) s += String.fromCharCode((bytes[i] << 8) | bytes[i + 1]);
    return s;
  }
  return Buffer.from(bytes).toString("latin1");
}

function extractTextFromPdfStream(content: string): string {
  const chunks: string[] = [];
  let out = "";
  let i = 0;
  const n = content.length;
  const emit = (s: string) => { out += s; };
  const newline = () => { if (out && !out.endsWith("\n")) out += "\n"; };
  while (i < n) {
    const ch = content[i];
    if (ch === "(") {
      // literal string
      let depth = 1;
      let j = i + 1;
      let raw = "";
      while (j < n && depth > 0) {
        const c = content[j];
        if (c === "\\") { raw += c + (content[j + 1] ?? ""); j += 2; continue; }
        if (c === "(") { depth++; raw += c; }
        else if (c === ")") { depth--; if (depth > 0) raw += c; }
        else raw += c;
        j++;
      }
      pendingStrings.push(decodePdfString(raw));
      i = j;
      continue;
    }
    if (ch === "<" && content[i + 1] !== "<") {
      let j = content.indexOf(">", i + 1);
      if (j > i) {
        const hex = content.slice(i + 1, j);
        if (/^[0-9a-fA-F\s]+$/.test(hex)) pendingStrings.push(decodePdfHex(hex));
        i = j + 1;
        continue;
      }
    }
    if (ch === "[") {
      // array (for TJ) — collect strings inside until ]
      let j = i + 1;
      let depth = 1;
      const parts: string[] = [];
      let text = "";
      while (j < n && depth > 0) {
        const c = content[j];
        if (c === "[") depth++;
        else if (c === "]") { depth--; if (depth === 0) break; }
        else if (c === "(") {
          let d = 1, k = j + 1, raw = "";
          while (k < n && d > 0) {
            const cc = content[k];
            if (cc === "\\") { raw += cc + (content[k + 1] ?? ""); k += 2; continue; }
            if (cc === "(") { d++; raw += cc; }
            else if (cc === ")") { d--; if (d > 0) raw += cc; }
            else raw += cc;
            k++;
          }
          text += decodePdfString(raw);
          j = k;
          continue;
        } else if (c === "<") {
          const k = content.indexOf(">", j + 1);
          if (k > j) { const hex = content.slice(j + 1, k); if (/^[0-9a-fA-F\s]+$/.test(hex)) text += decodePdfHex(hex); j = k + 1; continue; }
        } else if (c === "-" || (c >= "0" && c <= "9")) {
          // kerning adjustment: large negative value inserts a space
          let k = j;
          while (k < n && /[-0-9.]/.test(content[k])) k++;
          const num = Number(content.slice(j, k));
          if (Number.isFinite(num) && num < -120 && text && !text.endsWith(" ")) text += " ";
          j = k;
          continue;
        }
        j++;
      }
      pendingStrings.push(text);
      i = j + 1;
      continue;
    }
    if (/[A-Za-z'"*]/.test(ch)) {
      let j = i;
      while (j < n && /[A-Za-z0-9*'"]/.test(content[j])) j++;
      const op = content.slice(i, j);
      if (op === "Tj" || op === "TJ") {
        for (const s of pendingStrings) emit(s);
        pendingStrings.length = 0;
      } else if (op === "'" || op === "\"") {
        newline();
        for (const s of pendingStrings) emit(s);
        pendingStrings.length = 0;
      } else if (op === "Td" || op === "TD" || op === "T*" || op === "Tm") {
        newline();
        pendingStrings.length = 0;
      } else if (op === "ET") {
        newline();
        pendingStrings.length = 0;
      } else if (op === "BT") {
        newline();
        pendingStrings.length = 0;
      }
      i = j;
      continue;
    }
    i++;
  }
  if (out.trim()) chunks.push(out);
  return chunks.join("\n");
}
// per-stream scratch buffer (content extraction is synchronous)
const pendingStrings: string[] = [];

function extractPdf(buf: Buffer): ExtractResult {
  const latin = buf.toString("latin1");
  if (!latin.startsWith("%PDF-")) return { ok: false, code: "CORRUPT_PDF", error: "Missing %PDF- header" };
  const pages: ExtractedPage[] = [];
  // Map object number -> { dict, streamText? }
  const objects = new Map<number, { dict: string; stream?: Buffer }>();
  const objRe = /(\d+)\s+\d+\s+obj\b([\s\S]*?)endobj/g;
  let m: RegExpExecArray | null;
  while ((m = objRe.exec(latin))) {
    const num = Number(m[1]);
    const body = m[2];
    const si = body.indexOf("stream");
    if (si >= 0) {
      const dict = body.slice(0, si);
      let start = si + 6;
      if (body[start] === "\r" && body[start + 1] === "\n") start += 2;
      else if (body[start] === "\n" || body[start] === "\r") start += 1;
      let end = body.lastIndexOf("endstream");
      if (end < start) end = body.length;
      const rawStream = Buffer.from(body.slice(start, end), "latin1");
      let decoded: Buffer | null = rawStream;
      if (/\/FlateDecode/.test(dict)) {
        try { decoded = zlib.inflateSync(rawStream); } catch {
          try { decoded = zlib.inflateRawSync(rawStream); } catch { decoded = null; }
        }
      } else if (/\/Filter\s*\[?\s*\/(?!Flate)/.test(dict)) {
        decoded = null; // unsupported filter (DCT, etc.)
      }
      objects.set(num, { dict, stream: decoded ?? undefined });
    } else {
      objects.set(num, { dict: body });
    }
  }
  const streamText = (objNum: number): string => {
    const o = objects.get(objNum);
    if (!o?.stream) return "";
    const s = o.stream.toString("latin1");
    if (!/\bBT\b/.test(s)) return "";
    pendingStrings.length = 0;
    const t = extractTextFromPdfStream(s);
    pendingStrings.length = 0;
    return t;
  };
  // Ordered page objects
  const pageObjs: Array<{ num: number; dict: string }> = [];
  for (const [num, o] of objects) {
    if (/\/Type\s*\/Page\b(?!s)/.test(o.dict)) pageObjs.push({ num, dict: o.dict });
  }
  pageObjs.sort((a, b) => a.num - b.num);
  for (const p of pageObjs) {
    const contents = p.dict.match(/\/Contents\s+(\[[^\]]*\]|\d+\s+\d+\s+R)/);
    const nums: number[] = [];
    if (contents) {
      const refs = contents[1].matchAll(/(\d+)\s+\d+\s+R/g);
      for (const r of refs) nums.push(Number(r[1]));
    }
    let text = "";
    for (const n of nums) text += streamText(n) + "\n";
    text = cleanText(text);
    if (text) pages.push({ pageNo: pages.length + 1, text });
  }
  // Fallback: no page tree parsed → extract all content streams in object order.
  if (!pages.length) {
    const allNums = [...objects.keys()].sort((a, b) => a - b);
    for (const n of allNums) {
      const t = cleanText(streamText(n));
      if (t) pages.push({ pageNo: pages.length + 1, text: t });
    }
  }
  const text = cleanText(pages.map((p) => p.text).join("\n\n"));
  if (text.replace(/\s/g, "").length < 5) {
    return { ok: false, code: "PDF_NO_TEXT_LAYER", error: "PDF has no extractable text layer (scanned or image-only); OCR is required.", needsOcr: true, format: "pdf" };
  }
  return { ok: true, format: "pdf", pages, text, pageCount: pages.length, needsOcr: false };
}

/* ─────────────────────────── public API ─────────────────────────── */

export function extractDocument(input: { filename: string; buffer: Buffer; mimeType?: string }): ExtractResult {
  const name = safeUploadFilename(input.filename);
  const ext = path.extname(name).toLowerCase();
  const buf = input.buffer;
  if (!Buffer.isBuffer(buf) || buf.length === 0) return { ok: false, code: "EMPTY_FILE", error: "File is empty", format: ext.replace(".", "") };
  if (buf.length > maxUploadBytes()) return { ok: false, code: "FILE_TOO_LARGE", error: `File exceeds ${maxUploadBytes()} bytes`, format: ext.replace(".", "") };
  try {
    switch (ext) {
      case ".pdf": return extractPdf(buf);
      case ".docx": return extractDocx(buf);
      case ".xlsx": return extractXlsx(buf);
      case ".csv": return extractCsv(buf);
      case ".html":
      case ".htm": return extractHtml(buf);
      case ".md":
      case ".markdown":
      case ".txt": {
        const r = extractMarkdownOrText(buf);
        if (r.ok) r.format = ext === ".txt" ? "txt" : "markdown";
        return r;
      }
      default:
        return { ok: false, code: "UNSUPPORTED_FORMAT", error: `Unsupported file type: ${ext || "(none)"}`, format: ext.replace(".", "") };
    }
  } catch (e) {
    return { ok: false, code: "EXTRACT_FAILED", error: String((e as Error)?.message ?? e).slice(0, 200), format: ext.replace(".", "") };
  }
}
