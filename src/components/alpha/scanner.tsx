"use client";

import * as React from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, fmt, Loading, MockBadge, NoticeBox, SectionTitle, pnlCls } from "./shared";
import { ScanSearch, Save, Copy, GitBranch, Play, Trash2, Clock } from "lucide-react";

const OPS = [">", ">=", "<", "<=", "==", "!=", "CROSS_ABOVE", "CROSS_BELOW"];
const INDICATORS = ["RSI", "EMA", "SMA", "CLOSE", "MACD", "ATR", "ADX", "BB", "SUPERTREND", "VOLUME_RATIO", "VOLATILITY_PCT", "RETURN_PCT", "DIST_HIGH_PCT", "DIST_LOW_PCT", "HIGHEST", "LOWEST"];
const VALUE_INDICATORS = ["SMA", "EMA", "RSI", "HIGHEST", "LOWEST"];
const LEAF_TYPES = [
  { key: "INDICATOR", label: "Indicator" },
  { key: "PRICE", label: "Price" },
  { key: "VOLUME", label: "Volume ratio" },
  { key: "RELATIVE_STRENGTH", label: "Relative strength vs NIFTY" },
];

const DEFAULT_RULESET = {
  logic: "AND",
  conditions: [
    { type: "INDICATOR", indicator: "DIST_HIGH_PCT", params: { period: 20 }, operator: ">=", value: 0 },
    { type: "VOLUME", lookback: 20, operator: ">", value: 1.3 },
    { type: "INDICATOR", indicator: "RSI", params: { period: 14 }, operator: ">", value: 55 },
  ],
};
const DEFAULT_UNIVERSE = { exchange: "", sector: "", limit: 300 };
const clone = (x: any) => JSON.parse(JSON.stringify(x));

function newLeaf(type: string): any {
  if (type === "PRICE") return { type: "PRICE", field: "close", operator: ">", value: 100 };
  if (type === "VOLUME") return { type: "VOLUME", lookback: 20, operator: ">", value: 1.3 };
  if (type === "RELATIVE_STRENGTH") return { type: "RELATIVE_STRENGTH", lookback: 20, operator: ">", value: 0 };
  return { type: "INDICATOR", indicator: "RSI", params: { period: 14 }, operator: "<", value: 70 };
}
const newGroup = (): any => ({ logic: "AND", conditions: [newLeaf("INDICATOR")] });

function IndicatorParams({ indicator, params, onChange }: { indicator: string; params: any; onChange: (p: any) => void }) {
  const p = params ?? {};
  const num = (key: string, fallback: number, step = 1) => (
    <Input type="number" step={step} value={p[key] ?? fallback} title={key}
      onChange={(e) => onChange({ ...p, [key]: Number(e.target.value) })} className="w-16 h-8 text-xs" />
  );
  if (indicator === "CLOSE" || indicator === "PRICE") return null;
  if (indicator === "MACD") return (
    <span className="flex items-center gap-1">
      {num("fast", 12)}{num("slow", 26)}{num("signal", 9)}
      <select value={p.field ?? "macd"} onChange={(e) => onChange({ ...p, field: e.target.value })} className="h-8 rounded-md border bg-background px-1 text-xs" title="MACD field">
        {["macd", "signal", "hist"].map((f) => <option key={f} value={f}>{f}</option>)}
      </select>
    </span>
  );
  if (indicator === "BB") return (
    <span className="flex items-center gap-1">
      {num("period", 20)}{num("std", 2, 0.1)}
      <select value={p.field ?? "pctb"} onChange={(e) => onChange({ ...p, field: e.target.value })} className="h-8 rounded-md border bg-background px-1 text-xs" title="Bollinger field">
        {["pctb", "width_pct", "mid", "upper", "lower"].map((f) => <option key={f} value={f}>{f}</option>)}
      </select>
    </span>
  );
  if (indicator === "SUPERTREND") return (
    <span className="flex items-center gap-1">
      {num("period", 10)}{num("mult", 3, 0.1)}
      <select value={p.field ?? "direction"} onChange={(e) => onChange({ ...p, field: e.target.value })} className="h-8 rounded-md border bg-background px-1 text-xs" title="Supertrend field">
        {["direction", "level"].map((f) => <option key={f} value={f}>{f}</option>)}
      </select>
    </span>
  );
  return num(indicator === "VOLUME_RATIO" ? "lookback" : "period", 14);
}

function LeafEditor({ cond, onChange, onRemove, nested = false }: { cond: any; onChange: (c: any) => void; onRemove: () => void; nested?: boolean }) {
  const type = String(cond.type ?? "INDICATOR").toUpperCase();
  return (
    <div className="flex flex-wrap items-center gap-1.5 rounded-lg border bg-muted/20 p-2">
      {!nested && (
        <select value={type} onChange={(e) => onChange(newLeaf(e.target.value))} className="h-8 rounded-md border bg-background px-1.5 text-xs" aria-label="Condition type">
          {LEAF_TYPES.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
        </select>
      )}
      {type === "INDICATOR" && (
        <>
          <select value={cond.indicator ?? "RSI"} onChange={(e) => onChange({ ...cond, indicator: e.target.value, params: {} })} className="h-8 rounded-md border bg-background px-1.5 text-xs font-mono" aria-label="Indicator">
            {INDICATORS.map((x) => <option key={x} value={x}>{x}</option>)}
          </select>
          <IndicatorParams indicator={String(cond.indicator ?? "RSI").toUpperCase()} params={cond.params ?? {}} onChange={(p) => onChange({ ...cond, params: p })} />
        </>
      )}
      {type === "PRICE" && (
        <select value={cond.field ?? "close"} onChange={(e) => onChange({ ...cond, field: e.target.value })} className="h-8 rounded-md border bg-background px-1.5 text-xs" aria-label="Price field">
          {["close", "open", "high", "low"].map((f) => <option key={f} value={f}>{f}</option>)}
        </select>
      )}
      {(type === "VOLUME" || type === "RELATIVE_STRENGTH") && (
        <span className="flex items-center gap-1 text-[10px] text-muted-foreground">
          lookback
          <Input type="number" value={cond.lookback ?? 20} onChange={(e) => onChange({ ...cond, lookback: Number(e.target.value) })} className="w-16 h-8 text-xs" />
        </span>
      )}
      <select value={String(cond.operator ?? ">").toUpperCase()} onChange={(e) => onChange({ ...cond, operator: e.target.value })} className="h-8 rounded-md border bg-background px-1.5 text-xs font-mono" aria-label="Operator">
        {OPS.map((o) => <option key={o} value={o}>{o.replace(/_/g, " ")}</option>)}
      </select>
      {cond.valueIndicator ? (
        <span className="flex flex-wrap items-center gap-1">
          <select value={cond.valueIndicator.indicator ?? "SMA"} onChange={(e) => onChange({ ...cond, valueIndicator: { indicator: e.target.value, params: {} } })} className="h-8 rounded-md border bg-background px-1.5 text-xs font-mono" aria-label="Right-side indicator">
            {VALUE_INDICATORS.map((x) => <option key={x} value={x}>{x}</option>)}
          </select>
          <IndicatorParams indicator={String(cond.valueIndicator.indicator ?? "SMA").toUpperCase()} params={cond.valueIndicator.params ?? {}} onChange={(p) => onChange({ ...cond, valueIndicator: { ...cond.valueIndicator, params: p } })} />
          <Button size="sm" variant="ghost" className="h-8 text-[11px]" onClick={() => { const next = { ...cond }; delete next.valueIndicator; next.value = 0; onChange(next); }}>→ number</Button>
        </span>
      ) : (
        <span className="flex items-center gap-1">
          <Input type="number" step="any" value={cond.value ?? 0} onChange={(e) => onChange({ ...cond, value: Number(e.target.value) })} className="w-20 h-8 text-xs" aria-label="Value" />
          {type === "INDICATOR" && (
            <Button size="sm" variant="ghost" className="h-8 text-[11px]" onClick={() => { const next = { ...cond }; delete next.value; next.valueIndicator = { indicator: "SMA", params: { period: 20 } }; onChange(next); }}>vs indicator</Button>
          )}
        </span>
      )}
      <Button size="icon" variant="ghost" className="h-7 w-7 ml-auto" onClick={onRemove} aria-label="Remove condition" title="Remove condition">×</Button>
    </div>
  );
}

function GroupEditor({ node, onChange, onRemove, depth }: { node: any; onChange: (g: any) => void; onRemove?: () => void; depth: number }) {
  const conditions: any[] = Array.isArray(node?.conditions) ? node.conditions : [];
  const setChild = (i: number, v: any) => onChange({ ...node, conditions: conditions.map((c, j) => (j === i ? v : c)) });
  const removeChild = (i: number) => onChange({ ...node, conditions: conditions.filter((_, j) => j !== i) });
  const add = (c: any) => onChange({ ...node, conditions: [...conditions, c] });
  return (
    <div className={`rounded-xl border p-2.5 space-y-2 ${depth === 0 ? "bg-card" : "bg-muted/30 border-dashed"}`}>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Match</span>
        <select value={node?.logic ?? "AND"} onChange={(e) => onChange({ ...node, logic: e.target.value })} className="h-8 rounded-md border bg-background px-1.5 text-xs" aria-label="Group logic">
          <option value="AND">ALL (AND)</option>
          <option value="OR">ANY (OR)</option>
        </select>
        <Button size="sm" variant="outline" className="h-8 text-[11px]" onClick={() => add(newLeaf("INDICATOR"))}>+ Condition</Button>
        {depth < 4 && <Button size="sm" variant="outline" className="h-8 text-[11px]" onClick={() => add(newGroup())}>+ Group</Button>}
        {depth < 4 && <Button size="sm" variant="outline" className="h-8 text-[11px]" onClick={() => add({ type: "TIMEFRAME", timeframe: "1w", condition: newLeaf("INDICATOR") })}>+ Timeframe</Button>}
        {onRemove && <Button size="sm" variant="ghost" className="h-8 text-[11px] ml-auto" onClick={onRemove}>Remove group</Button>}
      </div>
      <div className="space-y-2">
        {conditions.map((c, i) => {
          if (c && Array.isArray(c.conditions)) {
            return <GroupEditor key={i} node={c} depth={depth + 1} onChange={(v) => setChild(i, v)} onRemove={() => removeChild(i)} />;
          }
          if (c && String(c.type).toUpperCase() === "TIMEFRAME") {
            return (
              <div key={i} className="rounded-lg border bg-muted/20 p-2 space-y-1.5">
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="font-semibold text-[11px]">Higher timeframe</span>
                  <select value={c.timeframe ?? "1w"} onChange={(e) => onChange({ ...node, conditions: conditions.map((x, j) => (j === i ? { ...c, timeframe: e.target.value, condition: newLeaf("INDICATOR") } : x)) })} className="h-8 rounded-md border bg-background px-1.5 text-xs" aria-label="Timeframe">
                    <option value="1w">Weekly (resampled from daily)</option>
                    <option value="1M">Monthly (resampled from daily)</option>
                  </select>
                  <Button size="icon" variant="ghost" className="h-7 w-7 ml-auto" onClick={() => removeChild(i)} aria-label="Remove condition">×</Button>
                </div>
                <LeafEditor nested cond={c.condition ?? newLeaf("INDICATOR")} onChange={(v) => setChild(i, { ...c, condition: v })} onRemove={() => removeChild(i)} />
              </div>
            );
          }
          return <LeafEditor key={i} cond={c} onChange={(v) => setChild(i, v)} onRemove={() => removeChild(i)} />;
        })}
        {conditions.length === 0 && <div className="text-[11px] text-muted-foreground">No conditions — add one.</div>}
      </div>
    </div>
  );
}

/**
 * Advanced Market Scanner (Module A): nested AND/OR visual rule builder,
 * presets, save/clone/version, scheduling, on-demand execution through the
 * deterministic scan.rules engine, deduplicated signals and evidence.
 * Keeps the original composite "Discovery Scan" as a second tab.
 */
export function Scanner({ onSendToCommittee }: { onSendToCommittee: (symbol: string) => void }) {
  const [tab, setTab] = React.useState<"rules" | "quick">("rules");
  const [defs, setDefs] = React.useState<any[]>([]);
  const [presets, setPresets] = React.useState<Record<string, any>>({});
  const [defId, setDefId] = React.useState("");
  const [name, setName] = React.useState("Momentum breakout");
  const [ruleset, setRuleset] = React.useState<any>(DEFAULT_RULESET);
  const [universe, setUniverse] = React.useState<any>(DEFAULT_UNIVERSE);
  const [topN, setTopN] = React.useState(25);
  const [notify, setNotify] = React.useState(false);
  const [running, setRunning] = React.useState(false);
  const [error, setError] = React.useState<Error | null>(null);
  const [runOut, setRunOut] = React.useState<any>(null);
  const [message, setMessage] = React.useState<string | null>(null);
  const [signals, setSignals] = React.useState<any[]>([]);
  const [runs, setRuns] = React.useState<any[]>([]);
  const [quick, setQuick] = React.useState<any>(null);
  const [quickBusy, setQuickBusy] = React.useState(false);

  const loadMeta = React.useCallback(async () => {
    try {
      const d = await api("/api/scan/definitions");
      setDefs(d.definitions ?? []);
      setPresets(d.presets ?? {});
    } catch (e) { setError(e as Error); }
  }, []);
  const loadFeed = React.useCallback(async () => {
    try {
      const d = await api("/api/scan/run");
      setSignals(d.signals ?? []);
      setRuns(d.runs ?? []);
    } catch { /* feed is non-critical */ }
  }, []);
  const loadQuick = React.useCallback(async () => {
    try { const d = await api("/api/scan"); if (d.run) setQuick(d); } catch { /* no prior quick run */ }
  }, []);
  React.useEffect(() => {
    queueMicrotask(() => { void loadMeta(); void loadFeed(); void loadQuick(); });
  }, [loadMeta, loadFeed, loadQuick]);

  const selectedDef = defs.find((d) => d.id === defId) ?? null;

  const selectDefinition = (id: string) => {
    setDefId(id); setRunOut(null); setMessage(null);
    if (!id) return;
    const d = defs.find((x) => x.id === id);
    if (!d) return;
    setName(d.name);
    setRuleset(clone(d.ruleset));
    setUniverse({ ...DEFAULT_UNIVERSE, ...(d.universeFilters ?? {}) });
    setTopN(Number(d.params?.top_n ?? 25) || 25);
  };
  const applyPreset = (key: string) => {
    const p = presets[key];
    if (!p) return;
    setDefId(""); setRunOut(null);
    setName(p.name ?? key);
    setRuleset(clone(p.ruleset));
  };
  const newBlank = () => {
    setDefId(""); setRunOut(null); setMessage(null);
    setName("New scan"); setRuleset(newGroup()); setUniverse(DEFAULT_UNIVERSE); setTopN(25);
  };

  const universePayload = () => ({
    exchange: universe.exchange || undefined,
    sector: universe.sector ? String(universe.sector).trim() : undefined,
    limit: Number(universe.limit) || 300,
  });

  const runAdhoc = async () => {
    setRunning(true); setError(null); setMessage(null);
    try {
      const out = await api("/api/scan/run", {
        method: "POST",
        body: JSON.stringify({ name, ruleset, universeFilters: universePayload(), params: { top_n: topN }, notify }),
      });
      setRunOut(out);
      await loadFeed();
    } catch (e) { setError(e as Error); }
    setRunning(false);
  };
  const runSaved = async (id: string) => {
    setRunning(true); setError(null); setMessage(null);
    try {
      const out = await api("/api/scan/run", { method: "POST", body: JSON.stringify({ definitionId: id, notify }) });
      setRunOut(out);
      await Promise.all([loadMeta(), loadFeed()]);
    } catch (e) { setError(e as Error); }
    setRunning(false);
  };
  const defAction = async (payload: Record<string, unknown>) => {
    setError(null); setMessage(null);
    try {
      const out = await api("/api/scan/definitions", { method: "POST", body: JSON.stringify(payload) });
      await loadMeta();
      if (out?.definition) {
        setDefId(out.definition.id);
        setName(out.definition.name);
        setRuleset(clone(out.definition.ruleset));
      }
      setMessage(
        payload.action === "schedule"
          ? `Schedule ${out.definition.scheduleEnabled ? `enabled (every ${out.definition.scheduleEveryMin} min)` : "disabled"} for "${out.definition.name}".`
          : payload.action === "delete"
            ? "Scanner definition deleted."
            : `Saved "${out.definition?.name ?? name}" v${out.definition?.version ?? 1}.`,
      );
    } catch (e) { setError(e as Error); }
  };

  const quickRun = async () => {
    setQuickBusy(true); setError(null);
    try { setQuick(await api("/api/scan", { method: "POST", body: JSON.stringify({ topN: 12 }) })); }
    catch (e) { setError(e as Error); }
    setQuickBusy(false);
  };

  const quickResults = quick?.results?.results ?? quick?.results;
  const outResults: any[] = runOut?.results ?? [];

  return (
    <div className="space-y-5">
      <SectionTitle
        title="Advanced Market Scanner"
        eyebrow="MODULE A · RULE SCANNER"
        subtitle="Nested AND/OR rule builder over indicators, price, volume, relative strength and higher timeframes. Matches are evaluated at the last closed bar only (no look-ahead), ranked by the existing transparent composite score, and stored with deduplicated signals."
        right={
          <div className="flex flex-wrap items-center gap-2">
            <MockBadge />
            <div className="flex rounded-lg border p-0.5">
              <Button size="sm" variant={tab === "rules" ? "default" : "ghost"} className="h-8 text-xs" onClick={() => setTab("rules")}>Rule Scanner</Button>
              <Button size="sm" variant={tab === "quick" ? "default" : "ghost"} className="h-8 text-xs" onClick={() => setTab("quick")}>Discovery Scan</Button>
            </div>
          </div>
        }
      />
      {error && <NoticeBox kind="warn"><b>{error.message}</b></NoticeBox>}
      {message && <NoticeBox>{message}</NoticeBox>}

      {tab === "quick" && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={quickRun} disabled={quickBusy}><ScanSearch className="h-4 w-4 mr-1" />{quickBusy ? "Scanning…" : "Run Discovery Scan"}</Button>
            <span className="text-[11px] text-muted-foreground">Whole-universe composite ranking (breakout, volume anomaly, momentum, RS vs NIFTY, trend quality, volatility regime) — the original scanner, unchanged.</span>
          </div>
          {quickResults?.length ? (
            <>
              <div className="text-xs text-muted-foreground">
                Last run {fmt.time(quick?.run?.ts)} · universe {quick?.run?.universeSize} · {quick?.run?.durationMs}ms
                {quick?.results?.skipped?.length ? ` · skipped (insufficient data): ${quick.results.skipped.length}` : ""}
              </div>
              <Card><CardContent className="pt-4">
                <Table>
                  <TableHeader><TableRow>
                    <TableHead>#</TableHead><TableHead>Symbol</TableHead><TableHead className="text-right">Score</TableHead>
                    <TableHead className="text-right">Close</TableHead><TableHead className="text-right">20d ret</TableHead>
                    <TableHead className="text-right">RS vs NIFTY</TableHead><TableHead className="text-right">Vol ×</TableHead>
                    <TableHead>Flags</TableHead><TableHead />
                  </TableRow></TableHeader>
                  <TableBody>
                    {quickResults.map((r: any, i: number) => (
                      <TableRow key={r.symbol}>
                        <TableCell className="text-muted-foreground">{i + 1}</TableCell>
                        <TableCell className="font-medium">{r.symbol}</TableCell>
                        <TableCell className="text-right tabular-nums font-semibold">{r.composite.toFixed(1)}</TableCell>
                        <TableCell className="text-right tabular-nums">{fmt.inr(r.close, 2)}</TableCell>
                        <TableCell className="text-right tabular-nums">{fmt.pct(r.metrics.ret_20d_pct)}</TableCell>
                        <TableCell className="text-right tabular-nums">{fmt.pct(r.metrics.rs_vs_index_pct)}</TableCell>
                        <TableCell className="text-right tabular-nums">{fmt.num(r.metrics.vol_ratio)}</TableCell>
                        <TableCell><div className="flex flex-wrap gap-1">{r.flags.slice(0, 3).map((f: string) => <Badge key={f} variant="outline" className="text-[9px]">{f.replace(/_/g, " ")}</Badge>)}</div></TableCell>
                        <TableCell><Button variant="outline" size="sm" onClick={() => onSendToCommittee(r.symbol)}>Committee →</Button></TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent></Card>
              <Card>
                <CardHeader className="pb-2"><CardTitle className="text-sm">Score transparency — component weights (configurable)</CardTitle></CardHeader>
                <CardContent>
                  <div className="flex flex-wrap gap-2">
                    {Object.entries(quick?.results?.weights ?? {}).map(([k, v]: any) => (
                      <Badge key={k} variant="outline" className="text-[10px]">{k.replace(/_/g, " ")}: {v}</Badge>
                    ))}
                  </div>
                  <p className="text-xs text-muted-foreground mt-2">{quick?.results?.note}</p>
                </CardContent>
              </Card>
            </>
          ) : (
            <NoticeBox>No discovery scan stored yet — press <b>Run Discovery Scan</b>. The scanner reads labeled local daily bars for all equities and ranks candidates with published weights.</NoticeBox>
          )}
        </>
      )}

      {tab === "rules" && (
        <>
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">Saved scans, versions and templates</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              <div className="flex flex-wrap items-end gap-2">
                <div>
                  <div className="text-[10px] text-muted-foreground mb-1">Saved definition</div>
                  <select value={defId} onChange={(e) => selectDefinition(e.target.value)} className="h-9 rounded-md border bg-background px-2 text-sm min-w-[200px]" aria-label="Saved scan definition">
                    <option value="">— New / unsaved ruleset —</option>
                    {defs.map((d) => <option key={d.id} value={d.id}>{d.name} · v{d.version}{d.scheduleEnabled ? " · scheduled" : ""}</option>)}
                  </select>
                </div>
                <div>
                  <div className="text-[10px] text-muted-foreground mb-1">Template preset</div>
                  <select defaultValue="" onChange={(e) => { applyPreset(e.target.value); e.currentTarget.value = ""; }} className="h-9 rounded-md border bg-background px-2 text-sm" aria-label="Scanner preset">
                    <option value="">Load a preset…</option>
                    {Object.entries(presets).map(([k, p]: any) => <option key={k} value={k}>{p.name ?? k}</option>)}
                  </select>
                </div>
                <Button variant="outline" size="sm" className="h-9" onClick={newBlank}>New blank scan</Button>
                {selectedDef && <span className="text-[11px] text-muted-foreground">last run {selectedDef.lastRunAt ? fmt.time(selectedDef.lastRunAt) : "never"}{selectedDef.lastStatus ? ` · ${selectedDef.lastStatus}` : ""}</span>}
              </div>
              {defs.length > 0 && (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader><TableRow>
                      <TableHead>Name</TableHead><TableHead>Version</TableHead><TableHead>Universe</TableHead>
                      <TableHead>Schedule</TableHead><TableHead>Last run</TableHead><TableHead>Actions</TableHead>
                    </TableRow></TableHeader>
                    <TableBody>
                      {defs.map((d) => (
                        <TableRow key={d.id}>
                          <TableCell className="text-xs font-medium">{d.name}</TableCell>
                          <TableCell className="text-xs">v{d.version}{d.parentId ? " (child)" : ""}</TableCell>
                          <TableCell className="text-xs text-muted-foreground">{[d.universeFilters?.exchange, d.universeFilters?.sector, d.universeFilters?.limit ? `≤${d.universeFilters.limit}` : null].filter(Boolean).join(" · ") || "All EQ"}</TableCell>
                          <TableCell>
                            <Button size="sm" variant="outline" className="h-7 text-[11px]" onClick={() => defAction({ action: "schedule", id: d.id, scheduleEnabled: !d.scheduleEnabled, scheduleEveryMin: d.scheduleEveryMin ?? 60 })}>
                              <Clock className="h-3 w-3 mr-1" />{d.scheduleEnabled ? `On · ${d.scheduleEveryMin}m` : "Off"}
                            </Button>
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground">{d.lastRunAt ? fmt.time(d.lastRunAt) : "never"}</TableCell>
                          <TableCell>
                            <div className="flex flex-wrap gap-1">
                              <Button size="sm" variant="outline" className="h-7 text-[11px]" onClick={() => runSaved(d.id)} disabled={running}><Play className="h-3 w-3 mr-1" />Run</Button>
                              <Button size="sm" variant="ghost" className="h-7 text-[11px]" onClick={() => selectDefinition(d.id)}>Load</Button>
                              <Button size="sm" variant="ghost" className="h-7 text-[11px]" onClick={() => defAction({ action: "clone", id: d.id, name: `${d.name} (copy)` })}><Copy className="h-3 w-3" /></Button>
                              <Button size="sm" variant="ghost" className="h-7 text-[11px]" onClick={() => defAction({ action: "delete", id: d.id })} aria-label={`Delete ${d.name}`}><Trash2 className="h-3 w-3" /></Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">Visual rule builder</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              <div className="flex flex-wrap items-end gap-2">
                <div>
                  <div className="text-[10px] text-muted-foreground mb-1">Scan name</div>
                  <Input value={name} onChange={(e) => setName(e.target.value)} className="w-56 h-9" />
                </div>
                <div>
                  <div className="text-[10px] text-muted-foreground mb-1">Exchange</div>
                  <select value={universe.exchange} onChange={(e) => setUniverse({ ...universe, exchange: e.target.value })} className="h-9 rounded-md border bg-background px-2 text-sm" aria-label="Exchange filter">
                    <option value="">NSE + BSE</option><option value="NSE">NSE only</option><option value="BSE">BSE only</option>
                  </select>
                </div>
                <div>
                  <div className="text-[10px] text-muted-foreground mb-1">Sector contains</div>
                  <Input value={universe.sector} onChange={(e) => setUniverse({ ...universe, sector: e.target.value })} className="w-36 h-9" placeholder="e.g. Bank" />
                </div>
                <div>
                  <div className="text-[10px] text-muted-foreground mb-1">Universe limit</div>
                  <Input type="number" value={universe.limit} onChange={(e) => setUniverse({ ...universe, limit: Number(e.target.value) })} className="w-20 h-9" />
                </div>
                <div>
                  <div className="text-[10px] text-muted-foreground mb-1">Top N</div>
                  <Input type="number" value={topN} onChange={(e) => setTopN(Number(e.target.value))} className="w-16 h-9" />
                </div>
                <label className="flex items-center gap-1.5 text-[11px] pb-2">
                  <input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} /> Telegram alert on new signals
                </label>
              </div>

              <GroupEditor node={ruleset} onChange={setRuleset} depth={0} />

              <div className="flex flex-wrap gap-2">
                <Button onClick={runAdhoc} disabled={running}><Play className="h-3.5 w-3.5 mr-1" />{running ? "Running…" : "Run rule scan (builder)"}</Button>
                {defId && <Button variant="outline" onClick={() => runSaved(defId)} disabled={running}><Play className="h-3.5 w-3.5 mr-1" />Run saved definition</Button>}
                <Button variant="outline" onClick={() => defAction({ action: "save", name, ruleset, universeFilters: universePayload(), params: { top_n: topN } })}><Save className="h-3.5 w-3.5 mr-1" />Save as new</Button>
                {defId && <Button variant="outline" onClick={() => defAction({ action: "clone", id: defId, name: `${name} (copy)` })}><Copy className="h-3.5 w-3.5 mr-1" />Clone</Button>}
                {defId && <Button variant="outline" onClick={() => defAction({ action: "newVersion", id: defId, ruleset, universeFilters: universePayload(), params: { top_n: topN } })}><GitBranch className="h-3.5 w-3.5 mr-1" />Save as new version</Button>}
              </div>
              <div className="text-[11px] text-muted-foreground">
                Indicators run on daily bars (260 bars) with parameters shown next to each indicator; weekly/monthly conditions resample the same OHLCV series (no future data). Saved definitions are versioned rows — saving a new version creates v(n+1) linked to its parent; nothing overwrites history.
              </div>
            </CardContent>
          </Card>

          {runOut && (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">Rule scan results — {runOut.scanName} · {runOut.matchedCount} matched of {runOut.universeSize} symbols</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="text-[11px] text-muted-foreground">
                  Run {runOut.runId} · IST day {runOut.dayKey} · {runOut.newSignals} new signal(s), {runOut.suppressedSignals} duplicate(s) suppressed · Telegram: {runOut.telegram} · {runOut.durationMs}ms
                  {runOut.skipped?.length ? ` · skipped (insufficient data): ${runOut.skipped.length}` : ""}
                </div>
                {outResults.length === 0 ? (
                  <NoticeBox>No symbol matched all conditions at the last closed bar. Adjust thresholds or universe filters and run again.</NoticeBox>
                ) : (
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader><TableRow>
                        <TableHead>#</TableHead><TableHead>Symbol</TableHead><TableHead>Sector</TableHead>
                        <TableHead className="text-right">Score</TableHead><TableHead className="text-right">Close</TableHead>
                        <TableHead className="text-right">20d ret</TableHead><TableHead className="text-right">RS</TableHead>
                        <TableHead className="text-right">Vol ×</TableHead><TableHead>Last bar</TableHead><TableHead>Source</TableHead>
                        <TableHead>Condition evidence</TableHead><TableHead />
                      </TableRow></TableHeader>
                      <TableBody>
                        {outResults.map((r: any, i: number) => (
                          <TableRow key={r.symbol}>
                            <TableCell className="text-muted-foreground">{i + 1}</TableCell>
                            <TableCell className="font-medium">{r.symbol}</TableCell>
                            <TableCell className="text-xs text-muted-foreground">{r.sector ?? "—"}</TableCell>
                            <TableCell className="text-right tabular-nums font-semibold">{fmt.num(r.composite, 1)}</TableCell>
                            <TableCell className="text-right tabular-nums">{fmt.inr(r.close, 2)}</TableCell>
                            <TableCell className={`text-right tabular-nums ${pnlCls(Number(r.metrics?.ret_20d_pct ?? 0))}`}>{fmt.pct(r.metrics?.ret_20d_pct)}</TableCell>
                            <TableCell className="text-right tabular-nums">{fmt.pct(r.metrics?.rs_vs_index_pct)}</TableCell>
                            <TableCell className="text-right tabular-nums">{fmt.num(r.metrics?.vol_ratio)}</TableCell>
                            <TableCell className="text-xs text-muted-foreground whitespace-nowrap">{r.last_ts ? String(r.last_ts).slice(0, 10) : "—"} · {r.data_points ?? "—"} bars</TableCell>
                            <TableCell className="text-xs"><Badge variant="outline" className="text-[9px]">{r.data_source}</Badge></TableCell>
                            <TableCell>
                              <div className="flex flex-wrap gap-1 max-w-[320px]">
                                {(r.evidence ?? []).map((ev: any, j: number) => (
                                  <Badge key={j} variant="outline" title={ev.detail ?? ev.label ?? ""} className={`text-[9px] ${ev.passed ? "border-emerald-500/40 text-emerald-700 dark:text-emerald-300" : "border-rose-500/40 text-rose-700 dark:text-rose-300"}`}>
                                    {ev.passed ? "✓" : "✗"} {ev.label ?? ev.indicator ?? "condition"}
                                  </Badge>
                                ))}
                              </div>
                            </TableCell>
                            <TableCell><Button variant="outline" size="sm" onClick={() => onSendToCommittee(r.symbol)}>Committee →</Button></TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
                <p className="text-[11px] text-muted-foreground">{runOut.note}</p>
              </CardContent>
            </Card>
          )}

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-sm">Recent signals (deduplicated per scan · symbol · IST day)</CardTitle></CardHeader>
              <CardContent>
                {signals.length === 0 ? (
                  <div className="text-xs text-muted-foreground py-2">No stored signals yet. Signals are written by rule scans; duplicates for the same day are suppressed.</div>
                ) : (
                  <div className="max-h-72 overflow-y-auto">
                    <Table>
                      <TableHeader><TableRow><TableHead>Time</TableHead><TableHead>Scan</TableHead><TableHead>Symbol</TableHead><TableHead className="text-right">Score</TableHead><TableHead>Alert</TableHead></TableRow></TableHeader>
                      <TableBody>
                        {signals.map((s) => (
                          <TableRow key={s.id}>
                            <TableCell className="text-[11px] text-muted-foreground">{fmt.time(s.createdAt)}</TableCell>
                            <TableCell className="text-xs">{s.scanName}</TableCell>
                            <TableCell className="text-xs font-medium">{s.symbol}</TableCell>
                            <TableCell className="text-right tabular-nums text-xs">{fmt.num(s.score, 1)}</TableCell>
                            <TableCell className="text-[11px]">{s.alerted ? "Sent" : "—"}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-sm">Recent scan runs (execution log)</CardTitle></CardHeader>
              <CardContent>
                {runs.length === 0 ? (
                  <div className="text-xs text-muted-foreground py-2">No rule scan runs yet.</div>
                ) : (
                  <Table>
                    <TableHeader><TableRow><TableHead>Time</TableHead><TableHead>Scan</TableHead><TableHead className="text-right">Universe</TableHead><TableHead className="text-right">Matched</TableHead><TableHead className="text-right">ms</TableHead></TableRow></TableHeader>
                    <TableBody>
                      {runs.map((r) => (
                        <TableRow key={r.id}>
                          <TableCell className="text-[11px] text-muted-foreground">{fmt.time(r.ts)}</TableCell>
                          <TableCell className="text-xs">{r.scanName ?? "—"}</TableCell>
                          <TableCell className="text-right tabular-nums text-xs">{r.universeSize}</TableCell>
                          <TableCell className="text-right tabular-nums text-xs">{r.matched ?? "—"}</TableCell>
                          <TableCell className="text-right tabular-nums text-xs">{r.durationMs}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
          </div>

          <NoticeBox>
            <b>Data freshness &amp; sources:</b> rules read labeled local daily bars (MOCK research dataset and/or synced EOD history); each result shows its last bar date and source. Scheduled scans run in the server background loop only when enabled on a saved definition (minimum 5 minutes) and send Telegram alerts only when Telegram is configured. Composite score = research-attention rank, not a probability of profit.
          </NoticeBox>
        </>
      )}
    </div>
  );
}
