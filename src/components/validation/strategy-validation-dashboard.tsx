"use client";

import * as React from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { api } from "@/components/alpha/shared";
import type { StoredValidationRun, ValidationRecord, ValidationStageResult } from "@/lib/validation/types";

const STATUS_TONE: Record<string, string> = {
  PASSED: "text-emerald-500 border-emerald-500/40",
  FAILED: "text-rose-500 border-rose-500/40",
  BLOCKED: "text-amber-500 border-amber-500/40",
  REQUIRES_REVIEW: "text-amber-500 border-amber-500/40",
  RUNNING: "text-sky-500 border-sky-500/40",
  NOT_STARTED: "text-muted-foreground border-border",
};

const DECISION_TONE: Record<string, string> = {
  QUALIFIED_FOR_SEPARATE_OWNER_REVIEW: "text-emerald-500 border-emerald-500/40",
  PAPER_TRADING_ELIGIBLE: "text-sky-500 border-sky-500/40",
  INSUFFICIENT_EVIDENCE: "text-amber-500 border-amber-500/40",
  REQUIRES_REMEDIATION: "text-amber-500 border-amber-500/40",
  PAPER_TRADING_FAILED: "text-rose-500 border-rose-500/40",
  REJECTED: "text-rose-500 border-rose-500/40",
};

function fmtVal(v: unknown): string {
  if (v === null || v === undefined) return "—";
  if (typeof v === "number") return Number.isFinite(v) ? (Math.abs(v) >= 100 ? v.toFixed(2) : v.toFixed(4)) : String(v);
  if (typeof v === "boolean") return v ? "yes" : "no";
  if (typeof v === "string") return v;
  return JSON.stringify(v);
}

function StageRow({ stage }: { stage: ValidationStageResult }) {
  const [open, setOpen] = React.useState(false);
  const failedCriteria = stage.criteria.filter((c) => !c.passed);
  return (
    <li className="rounded-md border">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full flex-wrap items-center justify-between gap-2 px-2 py-1.5 text-left text-xs hover:bg-muted/40"
      >
        <span className="flex min-w-0 items-center gap-2">
          <span className="w-5 shrink-0 font-mono text-[10px] text-muted-foreground">{stage.id}</span>
          <span className="truncate font-medium">{stage.name}</span>
        </span>
        <span className="flex items-center gap-2">
          {failedCriteria.length > 0 && (
            <span className="text-[10px] text-muted-foreground">{failedCriteria.length} failed check{failedCriteria.length > 1 ? "s" : ""}</span>
          )}
          <Badge variant="outline" className={`font-mono text-[10px] ${STATUS_TONE[stage.status] ?? ""}`}>{stage.status}</Badge>
          <span className="text-[10px] text-muted-foreground">{open ? "▲" : "▼"}</span>
        </span>
      </button>
      {open && (
        <div className="space-y-2 border-t px-2 py-2 text-[11px]">
          <div className="flex flex-wrap gap-2 text-[10px] text-muted-foreground">
            <span>key: <span className="font-mono">{stage.key}</span></span>
            <span>mandatory: {stage.mandatory ? "yes" : "no"}</span>
            <span>evidence: <span className="font-mono">{stage.evidence_label}</span></span>
            {stage.duration_ms != null && <span>{stage.duration_ms} ms</span>}
          </div>
          {stage.criteria.length > 0 ? (
            <ul className="space-y-0.5">
              {stage.criteria.map((c) => (
                <li key={c.name} className="flex items-start gap-1.5">
                  <span className={c.passed ? "text-emerald-500" : "text-rose-500"} aria-label={c.passed ? "passed" : "failed"}>{c.passed ? "✓" : "✗"}</span>
                  <span className="font-mono text-[10px]">{c.name}</span>
                  {c.detail && <span className="text-muted-foreground">— {c.detail}</span>}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground">No checks were executed for this stage.</p>
          )}
          {stage.reasons.length > 0 && (
            <div className="rounded border border-rose-500/30 bg-rose-500/5 p-1.5">
              <div className="font-semibold text-rose-500">Rejection / blocking reasons</div>
              <ul className="mt-0.5 list-disc pl-4 text-rose-600 dark:text-rose-300">
                {stage.reasons.map((r, i) => <li key={i}>{r}</li>)}
              </ul>
            </div>
          )}
          {stage.warnings.length > 0 && (
            <div className="rounded border border-amber-500/30 bg-amber-500/5 p-1.5">
              <div className="font-semibold text-amber-500">Warnings</div>
              <ul className="mt-0.5 list-disc pl-4 text-amber-600 dark:text-amber-300">
                {stage.warnings.map((r, i) => <li key={i}>{r}</li>)}
              </ul>
            </div>
          )}
          {Object.keys(stage.metrics ?? {}).length > 0 && (
            <div>
              <div className="mb-1 font-semibold text-muted-foreground">Test metrics (raw, not a profitability score)</div>
              <pre className="max-h-56 overflow-auto rounded bg-muted/50 p-2 text-[10px] leading-snug">{JSON.stringify(stage.metrics, null, 2)}</pre>
            </div>
          )}
        </div>
      )}
    </li>
  );
}

function Sections({ record }: { record: ValidationRecord }) {
  const regimes = record.regimes ?? {};
  const cells = regimes.performance_cells ?? {};
  const comp = record.engine_comparison ?? {};
  const ml = record.ml ?? {};
  const paper = record.paper ?? {};
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
        <div className="rounded-md border p-2 text-[11px]">
          <div className="mb-1 text-xs font-semibold">Dataset provenance</div>
          <dl className="grid grid-cols-2 gap-x-3 gap-y-0.5">
            {[
              ["Provider", record.dataset.provider],
              ["Classification", record.dataset.classification],
              ["Instrument", `${record.dataset.instrument} @ ${record.dataset.exchange}`],
              ["Rows", record.dataset.rows],
              ["Period", `${record.dataset.data_start} → ${record.dataset.data_end}`],
              ["License", record.dataset.license],
              ["Dataset fingerprint", record.fingerprints.dataset_fingerprint],
              ["Strategy fingerprint", record.fingerprints.strategy_fingerprint],
              ["Config hash", record.fingerprints.config_hash],
              ["Provenance", record.dataset.provenance],
            ].map(([k, v]) => (
              <React.Fragment key={String(k)}>
                <dt className="text-[10px] text-muted-foreground">{k}</dt>
                <dd className={k === "Provenance" ? "col-span-1 truncate font-mono text-[10px]" : "truncate font-mono text-[10px]"} title={String(v ?? "")}>{String(v ?? "—")}</dd>
              </React.Fragment>
            ))}
          </dl>
        </div>

        <div className="rounded-md border p-2 text-[11px]">
          <div className="mb-1 text-xs font-semibold">Market regimes tested</div>
          {Object.keys(cells).length === 0 ? (
            <p className="text-muted-foreground">No regime results: stage 9 did not run or was blocked.</p>
          ) : (
            <>
              <div className="mb-1 text-[10px] text-muted-foreground">
                Detected observations: {Object.entries(regimes.detected_regimes ?? {}).map(([k, v]) => `${k}=${v}`).join(", ")}
              </div>
              <table className="w-full text-[10px]">
                <thead><tr className="text-left text-muted-foreground"><th className="py-0.5">Regime</th><th>Trades</th><th>Expectancy (R)</th><th>Published</th></tr></thead>
                <tbody>
                  {Object.entries(cells).map(([name, c]: [string, any]) => (
                    <tr key={name} className="border-t">
                      <td className="py-0.5 font-mono">{name}</td>
                      <td>{c.n}</td>
                      <td>{fmtVal(c.expectancy_r)}</td>
                      <td className={c.published ? "text-emerald-500" : "text-amber-500"}>{c.published ? "yes" : `no (n<${regimes.min_sample})`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {Array.isArray(regimes.untested_regimes) && regimes.untested_regimes.length > 0 && (
                <p className="mt-1 text-amber-500">Untested regimes: {regimes.untested_regimes.map((u: any) => `${u.regime} (${u.reason})`).join("; ")}</p>
              )}
              {Array.isArray(regimes.conditions_not_observable) && regimes.conditions_not_observable.length > 0 && (
                <p className="mt-1 text-[10px] text-muted-foreground">Not observable with daily OHLC: {regimes.conditions_not_observable.join(", ")}</p>
              )}
            </>
          )}
        </div>

        <div className="rounded-md border p-2 text-[11px]">
          <div className="mb-1 text-xs font-semibold">Independent engine comparison (NautilusTrader)</div>
          {!comp.independent_engine && !comp.comparison_rows ? (
            <p className="text-amber-500">No independent-engine evidence supplied. Stage 10 requires a same-dataset, same-config comparison; agreement is not forced.</p>
          ) : (
            <>
              <div className="mb-1 text-[10px] text-muted-foreground">Engine: <span className="font-mono">{comp.independent_engine ?? "—"}</span> · documented differences are expected</div>
              {Array.isArray(comp.comparison_rows) && comp.comparison_rows.length > 0 && (
                <table className="w-full text-[10px]">
                  <thead><tr className="text-left text-muted-foreground"><th className="py-0.5">Metric</th><th>Alpha OS</th><th>Independent</th><th>Differs</th></tr></thead>
                  <tbody>
                    {comp.comparison_rows.map((row: any) => (
                      <tr key={row.metric} className="border-t">
                        <td className="py-0.5 font-mono">{row.metric}</td>
                        <td>{fmtVal(row.alpha_engine)}</td>
                        <td>{fmtVal(row.independent_engine)}</td>
                        <td>{row.differs ? "yes" : "no"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {Array.isArray(comp.explanations) && comp.explanations.length > 0 && (
                <ul className="mt-1 list-disc pl-4 text-[10px] text-muted-foreground">
                  {comp.explanations.map((e: string, i: number) => <li key={i}>{e}</li>)}
                </ul>
              )}
            </>
          )}
        </div>

        <div className="rounded-md border p-2 text-[11px]">
          <div className="mb-1 text-xs font-semibold">ML validation</div>
          {ml.applicable === false ? (
            <p className="text-muted-foreground">Not applicable: rule-based strategy (uses_ml=false). ML can never self-approve.</p>
          ) : Object.keys(ml).length === 0 ? (
            <p className="text-muted-foreground">ML validation did not run (stage 11 blocked by an earlier stage).</p>
          ) : (
            <div className="space-y-1">
              <div className="text-[10px] text-muted-foreground">
                rows={fmtVal(ml.rows)} · folds={fmtVal(ml.folds)} · purged_rows={fmtVal(ml.purged_rows_total)} · embargo={fmtVal(ml.embargo_bars)} · best={fmtVal(ml.best_model)}
              </div>
              {ml.baseline_majority && (
                <div className="text-[10px] text-muted-foreground">Majority baseline accuracy: {fmtVal(ml.baseline_majority.accuracy)}</div>
              )}
              {ml.models && Object.keys(ml.models).length > 0 && (
                <table className="w-full text-[10px]">
                  <thead><tr className="text-left text-muted-foreground"><th className="py-0.5">Model</th><th>Acc</th><th>Edge</th><th>ECE</th><th>F1</th></tr></thead>
                  <tbody>
                    {Object.entries(ml.models).map(([name, m]: [string, any]) => (
                      <tr key={name} className="border-t">
                        <td className="py-0.5 font-mono">{name}</td>
                        <td>{fmtVal(m.accuracy)}</td>
                        <td>{fmtVal(m.edge_vs_baseline)}</td>
                        <td>{fmtVal(m.ece)}</td>
                        <td>{fmtVal(m.f1)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <div className="text-[10px] text-muted-foreground">Self-approval prohibited: {ml.self_approval_prohibited ? "yes" : "—"} · automatic promotion: {ml.automatic_promotion ? "ON (invalid)" : "off"}</div>
            </div>
          )}
        </div>
      </div>

      <div className="rounded-md border p-2 text-[11px]">
        <div className="mb-1 text-xs font-semibold">Paper-trading status</div>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-[10px]">
          <span>Status: <span className="font-mono">{fmtVal(paper.status)}</span></span>
          <span>Admission eligible: <span className="font-mono">{fmtVal(paper.admission_eligible)}</span></span>
          <span>Observation days: {fmtVal(paper.observation_days)}</span>
          <span>Closed trades: {fmtVal(paper.closed_trades)}</span>
          <span>Net P&amp;L: {fmtVal(paper.net_pnl)}</span>
          <span>Mean slippage (bps): {fmtVal(paper.mean_abs_slippage_bps)}</span>
        </div>
        <p className="mt-1 text-[10px] text-muted-foreground">
          Paper qualification requires stages 1–11 passed, verified data and a pre-registered minimum observation period and trade sample. TEST_ONLY data can never qualify.
        </p>
      </div>
    </div>
  );
}

/** Strategy Validation Dashboard — Phase 3.
 *  RESEARCH / PAPER QUALIFICATION ONLY — NOT LIVE TRADING.
 *  There is no profitability score and no live-execution control. */
export function StrategyValidationDashboard() {
  const [runs, setRuns] = React.useState<StoredValidationRun[]>([]);
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [engine, setEngine] = React.useState<{ available: boolean; detail: string } | null>(null);
  const [presetAvailable, setPresetAvailable] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    try {
      const res = await api("/api/validation/strategy?limit=20");
      setRuns(res.runs ?? []);
      setEngine(res.engine ?? null);
      setPresetAvailable(Boolean(res.presetAvailable));
      setSelectedId((cur) => cur ?? (res.latest?.id ?? null));
      setError(null);
    } catch (e: any) {
      setError(String(e?.message ?? e));
    }
  }, []);

  React.useEffect(() => { queueMicrotask(() => { void load(); }) }, [load]);

  const selected = runs.find((r) => r.id === selectedId) ?? runs[0] ?? null;
  const record = selected?.record ?? null;

  const runPreset = async (preset: string) => {
    setBusy(true);
    setError(null);
    try {
      const res = await api("/api/validation/strategy", {
        method: "POST",
        body: JSON.stringify({ action: "run", preset }),
      });
      await load();
      if (res?.runId) setSelectedId(res.runId);
    } catch (e: any) {
      setError(String(e?.message ?? e));
      await load();
    }
    setBusy(false);
  };

  return (
    <Card className="border-dashed">
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-sm">Strategy Validation Pipeline — 13 stages</CardTitle>
          <Badge variant="outline" className="border-amber-500/60 font-mono text-[10px] text-amber-500">
            RESEARCH / PAPER QUALIFICATION ONLY — NOT LIVE TRADING
          </Badge>
        </div>
        <p className="text-[11px] text-muted-foreground">
          Unified validation kernel: data provenance, logic, leakage, backtest, costs, robustness, walk-forward, regimes, engine comparison, ML, paper qualification and independent review.
          A failed mandatory stage blocks all later stages. Nothing here promotes a strategy or authorises live trading; the owner decides separately.
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" onClick={() => runPreset("TEST_ONLY_BREAKOUT_10_LS")} disabled={busy || !presetAvailable || !engine?.available}>
            {busy ? "Running validation…" : "Run TEST_ONLY Donchian 10 fixture"}
          </Button>
          <Button size="sm" variant="outline" onClick={() => runPreset("TEST_ONLY_SMA_5_15_LS")} disabled={busy || !presetAvailable || !engine?.available}>
            {busy ? "Running validation…" : "Run TEST_ONLY SMA 5/15 fixture"}
          </Button>
          <span className="text-[10px] text-muted-foreground">
            Synthetic TEST_ONLY data only · cannot qualify for paper trading · {engine ? (engine.available ? "engine ready" : engine.detail) : "checking engine…"}
          </span>
        </div>

        {error && <p className="rounded border border-rose-500/40 bg-rose-500/5 p-2 text-xs text-rose-500">{error}</p>}

        {runs.length === 0 && !error && (
          <p className="text-xs text-muted-foreground">No validation runs yet. Run the TEST_ONLY fixture to exercise the 13-stage engine.</p>
        )}

        {runs.length > 0 && (
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-[240px_1fr]">
            <div className="space-y-1">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Run history</div>
              <ul className="max-h-[28rem] space-y-1 overflow-y-auto">
                {runs.map((r) => {
                  const active = selected?.id === r.id;
                  return (
                    <li key={r.id}>
                      <button
                        type="button"
                        onClick={() => setSelectedId(r.id)}
                        aria-pressed={active}
                        className={`w-full rounded-md border p-2 text-left text-[11px] ${active ? "border-primary bg-primary/5" : "hover:bg-muted/40"}`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="truncate font-mono text-[10px]">{r.record.strategy.strategy_id}</span>
                          <Badge variant="outline" className={`font-mono text-[9px] ${DECISION_TONE[r.decision ?? ""] ?? ""}`}>{r.decision ?? "—"}</Badge>
                        </div>
                        <div className="mt-0.5 text-[10px] text-muted-foreground">
                          v{r.record.strategy.version} · {r.record.dataset.classification} · {r.stages_passed}/13 passed
                        </div>
                        <div className="text-[10px] text-muted-foreground">{new Date(r.createdAt).toLocaleString()}</div>
                        {r.revalidation?.required && (
                          <div className="mt-0.5 text-[10px] text-amber-500">revalidation: {r.revalidation.triggers.join(", ")}</div>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>

            {record && selected && (
              <div className="space-y-3">
                <div className="rounded-md border p-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-semibold">
                        <span className="text-muted-foreground">Strategy name:</span> {record.strategy.name || record.strategy.strategy_id}{" "}
                        <span className="text-muted-foreground">· {record.strategy.strategy_id} v{record.strategy.version}</span>
                      </div>
                      <div className="text-[11px] text-muted-foreground">
                        Engine strategy: <span className="font-mono">{record.strategy.engine_strategy}</span> · timeframes 1D · dataset {String(record.dataset.classification)} · run {record.run_id.slice(0, 8)}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant="outline" className={`font-mono text-[10px] ${DECISION_TONE[record.decision] ?? ""}`}>{record.decision}</Badge>
                      <Badge variant="outline" className="font-mono text-[10px]">LIVE TRADING AUTHORISED: NO</Badge>
                    </div>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px]">
                    <span>Stages passed: <b>{record.stages_passed}</b>/13</span>
                    <span>Failed: <b>{record.stages_failed}</b></span>
                    <span>Blocked: <b>{record.stages_blocked}</b></span>
                    <span>Paper-trading eligible: <b>{record.paper_trading_eligible ? "YES (owner approval still required)" : "NO"}</b></span>
                    <span>Owner review qualified: <b>{record.qualified_for_separate_owner_review ? "yes" : "no"}</b></span>
                  </div>
                  {record.decision_reasons.length > 0 && (
                    <ul className="mt-2 list-disc pl-4 text-[11px] text-muted-foreground">
                      {record.decision_reasons.map((r, i) => <li key={i}>{r}</li>)}
                    </ul>
                  )}
                </div>

                <Sections record={record} />

                <div>
                  <div className="mb-1 text-xs font-semibold">Stage completion &amp; drill-down</div>
                  <ol className="space-y-1">
                    {record.stages.map((st) => <StageRow key={st.id} stage={st} />)}
                  </ol>
                </div>

                {(record.warnings.length > 0 || record.rejection_reasons.length > 0) && (
                  <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                    <div className="rounded-md border border-rose-500/30 bg-rose-500/5 p-2 text-[11px]">
                      <div className="mb-1 text-xs font-semibold text-rose-500">Rejection / blocking reasons</div>
                      {record.rejection_reasons.length === 0 ? <p className="text-muted-foreground">None recorded.</p> : (
                        <ul className="list-disc space-y-0.5 pl-4 text-rose-600 dark:text-rose-300">
                          {record.rejection_reasons.map((r, i) => <li key={i}>{r}</li>)}
                        </ul>
                      )}
                    </div>
                    <div className="rounded-md border border-amber-500/30 bg-amber-500/5 p-2 text-[11px]">
                      <div className="mb-1 text-xs font-semibold text-amber-500">Outstanding warnings &amp; limitations</div>
                      <ul className="list-disc space-y-0.5 pl-4 text-amber-600 dark:text-amber-300">
                        {record.warnings.slice(0, 12).map((w, i) => <li key={`w${i}`}>{w}</li>)}
                        {record.limitations.slice(0, 6).map((w, i) => <li key={`l${i}`}>{w}</li>)}
                      </ul>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                  <div className="rounded-md border p-2 text-[11px]">
                    <div className="mb-1 text-xs font-semibold">Approval &amp; revalidation history</div>
                    <div className="text-[10px] text-muted-foreground">
                      Revalidation required: <b>{selected.revalidation?.required ? "YES" : "no"}</b>
                      {selected.revalidation?.triggers?.length ? ` · triggers: ${selected.revalidation.triggers.join(", ")}` : ""}
                    </div>
                    {selected.revalidation?.invalidated_previous_run_ids?.length ? (
                      <div className="mt-1 text-[10px] text-amber-500">
                        Previous approvals invalidated (evidence marked STALE, old records kept): {selected.revalidation.invalidated_previous_run_ids.map((x) => x.slice(0, 8)).join(", ")}
                      </div>
                    ) : (
                      <div className="mt-1 text-[10px] text-muted-foreground">No previous approval invalidated by this run.</div>
                    )}
                    {selected.revalidation?.notes?.length ? (
                      <ul className="mt-1 list-disc pl-4 text-[10px] text-muted-foreground">
                        {selected.revalidation.notes.map((n, i) => <li key={i}>{n}</li>)}
                      </ul>
                    ) : null}
                    <p className="mt-1 text-[10px] text-muted-foreground">
                      This pipeline never changes StrategyRegistry. Approval history is append-only; evidence from a materially changed strategy is marked STALE rather than reused.
                    </p>
                  </div>

                  <div className="rounded-md border p-2 text-[11px]">
                    <div className="mb-1 text-xs font-semibold">Audit trail</div>
                    <ul className="max-h-48 space-y-0.5 overflow-y-auto text-[10px]">
                      {record.audit.map((a, i) => (
                        <li key={i} className="flex items-start justify-between gap-2 border-b border-border/50 py-0.5 last:border-0">
                          <span className="font-mono">{a.event}{a.stage_id ? ` · ${a.stage_id}` : ""}</span>
                          <span className="text-muted-foreground">{new Date(a.at).toLocaleTimeString()}</span>
                        </li>
                      ))}
                    </ul>
                    <p className="mt-1 text-[10px] text-muted-foreground">Engine: {record.engine_version} · phase {record.phase} · {record.environment}</p>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
