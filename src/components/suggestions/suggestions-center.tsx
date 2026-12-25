"use client";

import * as React from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { api } from "@/components/alpha/shared";

export function SuggestionsCenter() {
  const [suggestions, setSuggestions] = React.useState<any[]>([]);
  const [filter, setFilter] = React.useState<string>("ALL");
  const [generating, setGenerating] = React.useState(false);

  const load = React.useCallback(async () => {
    try {
      const url = filter === "ALL" ? "/api/suggestions" : `/api/suggestions?status=${filter}`;
      const res = await api(url);
      setSuggestions(res.suggestions ?? []);
    } catch { /* ignore */ }
  }, [filter]);

  React.useEffect(() => { queueMicrotask(() => { void load(); }); const t = setInterval(load, 15000); return () => clearInterval(t); }, [load]);

  const generate = async () => {
    setGenerating(true);
    try { await api("/api/suggestions", { method: "POST", body: JSON.stringify({ action: "generate" }) }); await load(); }
    catch { /* ignore */ }
    setGenerating(false);
  };

  const updateStatus = async (id: string, status: string) => {
    try { await api(`/api/suggestions/${id}`, { method: "PATCH", body: JSON.stringify({ status, actor: "OWNER" }) }); await load(); }
    catch { /* ignore */ }
  };

  const statusColor = (s: string) => s === "APPROVED" || s === "IMPLEMENTED" || s === "VERIFIED" ? "text-emerald-500" : s === "REJECTED" || s === "VALIDATION_FAILED" || s === "ROLLED_BACK" ? "text-rose-500" : "text-amber-500";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold tracking-tight">Suggestions Center <span className="text-muted-foreground">· Intelligent Improvements</span></h1>
          <p className="mt-1 max-w-3xl text-xs text-muted-foreground">
            Evidence-based suggestions. Every item comes from real backend records. Suggestions are not instructions or authorization.
          </p>
        </div>
        <Button onClick={generate} disabled={generating}>{generating ? "Generating…" : "Generate Suggestions"}</Button>
      </div>

      <div className="flex flex-wrap gap-2">
        {["ALL","NEW","UNDER_REVIEW","VERIFIED","APPROVED","REJECTED","EXPERIMENTING","IMPLEMENTED"].map((s) => (
          <Button key={s} size="sm" variant={filter === s ? "default" : "outline"} onClick={() => setFilter(s)}>{s}</Button>
        ))}
      </div>

      <div className="space-y-3">
        {suggestions.length === 0 && <p className="text-xs text-muted-foreground">No suggestions. Click Generate.</p>}
        {suggestions.map((s) => (
          <Card key={s.id}>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center justify-between text-sm">
                <span>{s.title}</span>
                <div className="flex items-center gap-2">
                  <Badge variant="outline">{s.category}</Badge>
                  <Badge variant="outline" className={statusColor(s.status)}>{s.status}</Badge>
                </div>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-xs">
              <div><span className="font-medium">Problem:</span> {s.problem}</div>
              <div><span className="font-medium">Why:</span> {s.why}</div>
              <div><span className="font-medium">Expected benefit:</span> {s.expectedBenefit}</div>
              <div><span className="font-medium">Risks:</span> {s.risks}</div>
              <div className="flex flex-wrap gap-3 text-[10px] text-muted-foreground">
                <span>Complexity: {s.complexity}</span>
                <span>Resource: {s.resourceCost}</span>
                <span>Confidence: {(s.confidence * 100).toFixed(0)}%</span>
                <span>Approval: {s.approval}</span>
              </div>
              <div className="text-[10px] text-muted-foreground">Validation: {s.validationCriteria}</div>
              <div className="flex flex-wrap gap-2 pt-1">
                <Button size="sm" variant="outline" onClick={() => updateStatus(s.id, "UNDER_REVIEW")}>Review</Button>
                <Button size="sm" variant="outline" onClick={() => updateStatus(s.id, "VERIFIED")}>Verify</Button>
                <Button size="sm" variant="outline" onClick={() => updateStatus(s.id, "APPROVED")}>Approve</Button>
                <Button size="sm" variant="outline" onClick={() => updateStatus(s.id, "REJECTED")}>Reject</Button>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
