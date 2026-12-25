"use client";
import React from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

async function api(path: string, init?: RequestInit) {
  const res = await fetch(path, { ...init, headers: { "Content-Type": "application/json", ...(init?.headers || {}) } });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json?.ok === false) throw new Error(json?.error || `HTTP ${res.status}`);
  return json;
}

export function SkillCenter() {
  const [skills, setSkills] = React.useState<any[]>([]);
  const [gaps, setGaps] = React.useState<any[]>([]);
  const [stats, setStats] = React.useState<any>(null);
  const [suggestions, setSuggestions] = React.useState<any>(null);
  const [assignments, setAssignments] = React.useState<any[]>([]);
  const [title, setTitle] = React.useState("");
  const [query, setQuery] = React.useState("");

  const load = React.useCallback(async () => {
    try {
      const s = await api("/api/skills");
      setSkills(s?.data?.rows ?? []);
      const g = await api("/api/skills/gaps");
      setGaps(g?.data?.rows ?? []);
      const st = await api("/api/skills/stats");
      setStats(st?.data?.stats ?? null);
      setSuggestions(st?.data?.suggestions ?? null);
      const a = await api("/api/skills/assignments");
      setAssignments(a?.data?.rows ?? []);
    } catch { /* ignore */ }
  }, []);

  React.useEffect(() => { queueMicrotask(() => { void load(); }) }, [load]);

  const createDraft = async () => {
    if (!title || !query) return;
    await api("/api/skills/knowledge-to-draft", { method: "POST", body: JSON.stringify({ title, query }) });
    setTitle(""); setQuery("");
    load();
  };

  const createGap = async () => {
    const topic = prompt("Skill gap topic:");
    if (!topic) return;
    await api("/api/skills/gaps", { method: "POST", body: JSON.stringify({ topic }) });
    load();
  };

  return (
    <div className="space-y-4">
      <Tabs defaultValue="skills">
        <TabsList>
          <TabsTrigger value="skills">Skills</TabsTrigger>
          <TabsTrigger value="gaps">Gaps</TabsTrigger>
          <TabsTrigger value="assignments">Assignments</TabsTrigger>
          <TabsTrigger value="stats">Stats</TabsTrigger>
        </TabsList>

        <TabsContent value="skills" className="space-y-3">
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">Knowledge-to-Skill Draft</CardTitle></CardHeader>
            <CardContent className="space-y-2">
              <Input placeholder="Skill title" value={title} onChange={(e) => setTitle(e.target.value)} />
              <Input placeholder="Knowledge query" value={query} onChange={(e) => setQuery(e.target.value)} />
              <Button size="sm" onClick={createDraft}>Create Draft from Knowledge</Button>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">Skills ({skills.length})</CardTitle></CardHeader>
            <CardContent className="space-y-2 max-h-[500px] overflow-y-auto">
              {skills.length === 0 && <p className="text-xs text-muted-foreground">No skills.</p>}
              {skills.map((s: any) => (
                <div key={s.id} className="rounded-md border p-2 text-xs space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold">{s.title}</span>
                    <Badge variant="outline" className={s.status === "APPROVED" ? "text-emerald-500" : s.status === "REJECTED" ? "text-red-500" : "text-amber-500"}>{s.status}</Badge>
                  </div>
                  <div className="text-muted-foreground">{s.category} · v{s.version} · {s.evidenceLabel}</div>
                  <div className="text-muted-foreground">{s.description}</div>
                </div>
              ))}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="gaps" className="space-y-3">
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">Skill Gaps</CardTitle></CardHeader>
            <CardContent className="space-y-2">
              <Button size="sm" onClick={createGap}>Add Gap</Button>
              <div className="space-y-2 max-h-[500px] overflow-y-auto mt-2">
                {gaps.length === 0 && <p className="text-xs text-muted-foreground">No gaps.</p>}
                {gaps.map((g: any) => (
                  <div key={g.id} className="rounded-md border p-2 text-xs">
                    <div className="flex items-center justify-between"><span className="font-semibold">{g.topic}</span><Badge variant="outline">{g.status}</Badge></div>
                    <div className="text-muted-foreground">{g.priority} · {g.identifiedBy}</div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="assignments" className="space-y-3">
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">Skill Assignments ({assignments.length})</CardTitle></CardHeader>
            <CardContent className="space-y-2 max-h-[500px] overflow-y-auto">
              {assignments.length === 0 && <p className="text-xs text-muted-foreground">No assignments.</p>}
              {assignments.map((a: any) => (
                <div key={a.id} className="rounded-md border p-2 text-xs">
                  <div className="font-semibold">{a.skill?.title ?? a.skillId}</div>
                  <div className="text-muted-foreground">{a.agentRole} · {a.assignedBy}</div>
                </div>
              ))}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="stats" className="space-y-3">
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">Skill Stats</CardTitle></CardHeader>
            <CardContent className="text-xs space-y-1">
              {stats ? (
                <>
                  <div>Total: {stats.total} · Assignments: {stats.assignments} · Open gaps: {stats.openGaps}</div>
                  <div>By status: {Object.entries(stats.byStatus || {}).map(([k,v]) => `${k}:${v}`).join(", ")}</div>
                  <div>By category: {Object.entries(stats.byCategory || {}).map(([k,v]) => `${k}:${v}`).join(", ")}</div>
                </>
              ) : <p className="text-muted-foreground">Loading…</p>}
            </CardContent>
          </Card>
          {suggestions && (
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-sm">Improvement Suggestions</CardTitle></CardHeader>
              <CardContent className="text-xs space-y-1">
                <div>Rejected: {suggestions.rejected} · Unverified: {suggestions.unverified}</div>
              </CardContent>
            </Card>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
