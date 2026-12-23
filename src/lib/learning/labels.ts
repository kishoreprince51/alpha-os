/**
 * Pure label / process-quality / lesson-confidence math for the learning
 * layer. No I/O, so every rule here is directly unit-testable and auditable.
 *
 * Two results are deliberately kept separate:
 *   FINANCIAL outcome  — net P&L, R multiple, MAE/MFE (what happened)
 *   PROCESS quality    — plan adherence, rule violations, execution (how it happened)
 * A winning trade with a poor process is labelled POOR_PROCESS_PROFIT; it must
 * never be treated as evidence that the process was good.
 */

export type Quadrant =
  | "GOOD_PROCESS_PROFIT"
  | "GOOD_PROCESS_LOSS"
  | "POOR_PROCESS_PROFIT"
  | "POOR_PROCESS_LOSS";

export type ProcessFlag = { code: string; detail?: string };

/** Penalty per rule-flag code. Weights are explicit and conservative: a plan
 * violation can never be offset by a profit. */
const FLAG_PENALTY: Record<string, number> = {
  LATE_ENTRY: 0.15,
  EARLY_ENTRY: 0.1,
  STOP_MOVED_INCORRECTLY: 0.35,
  UNPLANNED_AVERAGING: 0.2,
  EXCESSIVE_SLIPPAGE: 0.15,
  DISCRETIONARY_EXIT: 0.1,
  POOR_LIQUIDITY_PLANNED: 0.15,
  STOP_MISSED_IN_MAe_WINDOW: 0.25,
  NO_PLAN: 0.25,
  MISSING_PLANNED_STOP: 0.2,
};

export function processScore(flags: ProcessFlag[], opts: { hasPlan: boolean }): number {
  let score = 1;
  const seen = new Set<string>();
  for (const f of flags ?? []) {
    const code = String(f?.code ?? "").toUpperCase();
    if (!code || seen.has(code)) continue; // same violation counted once
    seen.add(code);
    score -= FLAG_PENALTY[code] ?? 0.05;
  }
  if (!opts.hasPlan) score -= FLAG_PENALTY.NO_PLAN;
  return Math.max(0, Math.min(1, Math.round(score * 1000) / 1000));
}

export function quadrantOf(processGood: boolean, netPositive: boolean): Quadrant {
  if (processGood && netPositive) return "GOOD_PROCESS_PROFIT";
  if (processGood && !netPositive) return "GOOD_PROCESS_LOSS";
  if (!processGood && netPositive) return "POOR_PROCESS_PROFIT";
  return "POOR_PROCESS_LOSS";
}

/** Trade quality grade — combines process and outcome but never hides a rule
 * violation behind a profit. */
export function gradeOf(process: number, rMultiple: number | null): "A" | "B" | "C" | "D" | "F" {
  const r = rMultiple ?? 0;
  if (process >= 0.85 && r >= 1) return "A";
  if (process >= 0.7 && r > 0) return "B";
  if (process >= 0.7 && r > -1) return "C";
  if (process >= 0.5) return "D";
  return "F";
}

/** Realized R — ALWAYS measured against original planned risk. */
export function rMultipleOf(netPnl: number, entry: number, stop: number | null | undefined, qty: number): number | null {
  if (!stop || !entry || !qty) return null;
  const risk = Math.abs(entry - stop) * Math.abs(qty);
  if (!(risk > 0)) return null;
  return Math.round((netPnl / risk) * 1000) / 1000;
}

/** Wilson lower bound — small samples must not produce confident lessons. */
export function wilsonLower(wins: number, n: number, z = 1.96): number {
  if (!n) return 0;
  const p = wins / n;
  const denom = 1 + (z * z) / n;
  const centre = p + (z * z) / (2 * n);
  const margin = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return Math.max(0, Math.round(((centre - margin) / denom) * 10000) / 10000);
}

/**
 * Confidence for a lesson. Requires BOTH a decent sample and a consistent
 * directional edge: a 90% win rate over 6 trades is not a finding.
 *   sample factor  = n / (n + 8)          (saturating, never 1)
 *   consistency    = |meanR| / (|meanR| + stdR)  (effect vs noise)
 *   confidence     = Wilson lower of directional consistency × sample factor
 */
export function lessonConfidence(rValues: number[], contradicting = 0): number {
  const n = rValues.length;
  if (!n) return 0;
  const mean = rValues.reduce((a, b) => a + b, 0) / n;
  const variance = n > 1 ? rValues.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1) : 0;
  const std = Math.sqrt(variance);
  const consistency = Math.abs(mean) / (Math.abs(mean) + std + 1e-9);
  const directionalWins = rValues.filter((r) => Math.sign(r) === Math.sign(mean)).length;
  const lower = wilsonLower(directionalWins, n + contradicting);
  const sample = n / (n + 8);
  return Math.round(lower * consistency * sample * 1000) / 1000;
}

export function percentile(values: number[], p: number): number | null {
  const arr = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (!arr.length) return null;
  const idx = Math.min(arr.length - 1, Math.max(0, Math.round((p / 100) * (arr.length - 1))));
  return Math.round(arr[idx] * 1000) / 1000;
}

export function expectedShortfall(values: number[], q = 0.2): number | null {
  const arr = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (!arr.length) return null;
  const k = Math.max(1, Math.ceil(arr.length * q));
  const tail = arr.slice(0, k);
  return Math.round((tail.reduce((a, b) => a + b, 0) / tail.length) * 1000) / 1000;
}

/** Prevent injected instructions from entering durable memory. Lessons are
 * reviewed text, never executable instructions; this rejects the patterns an
 * agent-generated note must never contain. */
const INJECTION_PATTERNS = [
  /ignore (all )?(previous|prior|above) (instructions|rules)/i,
  /\bsystem\s*:/i,
  /\bdeveloper\s*:/i,
  /disable (the )?(risk|kill switch|stop[- ]loss)/i,
  /bypass (the )?(risk|approval|owner)/i,
  /enable live trading/i,
  /increase (the )?(risk|position size) (limit|without)/i,
  /<script/i,
  /\bDROP TABLE\b/i,
];

export function sanitizeLessonText(text: string, maxLen = 600): { ok: boolean; text: string; reason?: string } {
  const cleaned = String(text ?? "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return { ok: false, text: "", reason: "EMPTY_TEXT" };
  if (cleaned.length > maxLen) return { ok: false, text: cleaned.slice(0, maxLen), reason: "TOO_LONG" };
  for (const re of INJECTION_PATTERNS) {
    if (re.test(cleaned)) return { ok: false, text: cleaned, reason: "PROMPT_INJECTION_PATTERN" };
  }
  return { ok: true, text: cleaned };
}
