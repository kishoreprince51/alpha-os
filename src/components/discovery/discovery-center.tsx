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

export function DiscoveryCenter() {
  const [candidates, setCandidates] = React.useState<any[]>([]);
  const [sources, setSources] = React.useState<any[]>([]);
  const [jobs, setJobs] = React.useState<any[]>([]);
  const [title, setTitle] = React.useState("");
  const [topic, setTopic] = React.useState("");

  const load = React.useCallback(async () => {
    try {
      const c = await api("/api/knowledge/discovery");
      setCandidates(c?.data?.rows ?? []);
      const s = await api("/api/knowledge/sources");
      setSources(s?.data?.rows ?? []);
      const j = await api("/api/knowledge/documentation");
      setJobs(j?.data?.rows ?? []);
    } catch { /* ignore */ }
  }, []);

  React.useEffect(() => { queueMicrotask(() => { void load(); }) }, [load]);

  const register = async () => {
    if (!title || !topic) return;
    await api("/api/knowledge/discovery", { method: "POST", body: JSON.stringify({ topic, title }) });
    setTitle(""); setTopic("");
    load();
  };

  const submit = async (id: string) => {
    await api("/api/knowledge/discovery", { method: "POST", body: JSON.stringify({ action: "submit", candidateId: id }) });
    load();
  };

  const approve = async (id: string) => {
    await api("/api/knowledge/compliance", { method: "POST", body: JSON.stringify({ sourceId: id, status: "APPROVED_FOR_PROCESSING", decision: "APPROVED" }) });
    load();
  };

  return (
    <div className="space-y-4">
      <Tabs defaultValue="discovery">
        <TabsList>
          <TabsTrigger value="discovery">Discovery</TabsTrigger>
          <TabsTrigger value="sources">Sources</TabsTrigger>
          <TabsTrigger value="compliance">Compliance</TabsTrigger>
          <TabsTrigger value="documentation">Documentation</TabsTrigger>
        </TabsList>

        <TabsContent value="discovery" className="space-y-3">
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">Register Discovery Candidate</CardTitle></CardHeader>
            <CardContent className="space-y-2">
              <Input placeholder="Topic" value={topic} onChange={(e) => setTopic(e.target.value)} />
              <Input placeholder="Source title" value={title} onChange={(e) => setTitle(e.target.value)} />
              <Button size="sm" onClick={register}>Register</Button>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">Candidates ({candidates.length})</CardTitle></CardHeader>
            <CardContent className="space-y-2 max-h-[400px] overflow-y-auto">
              {candidates.length === 0 && <p className="text-xs text-muted-foreground">No candidates.</p>}
              {candidates.map((c: any) => (
                <div key={c.id} className="rounded-md border p-2 text-xs flex items-center justify-between">
                  <div>
                    <div className="font-semibold">{c.title}</div>
                    <div className="text-muted-foreground">{c.topic} · {c.status}</div>
                  </div>
                  {c.status === "DISCOVERED" && <Button size="sm" variant="outline" onClick={() => submit(c.id)}>Submit</Button>}
                </div>
              ))}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="sources" className="space-y-3">
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">Knowledge Sources ({sources.length})</CardTitle></CardHeader>
            <CardContent className="space-y-2 max-h-[500px] overflow-y-auto">
              {sources.length === 0 && <p className="text-xs text-muted-foreground">No sources.</p>}
              {sources.map((s: any) => (
                <div key={s.id} className="rounded-md border p-2 text-xs space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold">{s.title}</span>
                    <Badge variant="outline" className={s.complianceStatus === "APPROVED_FOR_PROCESSING" ? "text-emerald-500" : "text-amber-500"}>{s.complianceStatus}</Badge>
                  </div>
                  <div className="text-muted-foreground">{s.sourceType} · {s.discoveryMethod} · extraction: {String(s.extractionAllowed)}</div>
                </div>
              ))}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="compliance" className="space-y-3">
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">Compliance Review</CardTitle></CardHeader>
            <CardContent className="space-y-2 max-h-[500px] overflow-y-auto">
              {sources.filter((s: any) => s.complianceStatus !== "APPROVED_FOR_PROCESSING").map((s: any) => (
                <div key={s.id} className="rounded-md border p-2 text-xs flex items-center justify-between">
                  <div>
                    <div className="font-semibold">{s.title}</div>
                    <div className="text-muted-foreground">{s.complianceStatus}</div>
                  </div>
                  <Button size="sm" variant="outline" onClick={() => approve(s.id)}>Approve</Button>
                </div>
              ))}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="documentation" className="space-y-3">
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">Documentation Jobs ({jobs.length})</CardTitle></CardHeader>
            <CardContent className="space-y-2 max-h-[500px] overflow-y-auto">
              {jobs.length === 0 && <p className="text-xs text-muted-foreground">No jobs.</p>}
              {jobs.map((j: any) => (
                <div key={j.id} className="rounded-md border p-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold">{j.sourceId}</span>
                    <Badge variant="outline" className={j.status === "COMPLETED" ? "text-emerald-500" : j.status === "FAILED" ? "text-red-500" : "text-amber-500"}>{j.status}</Badge>
                  </div>
                  <div className="text-muted-foreground">{j.stage} · {j.progress}%</div>
                  {j.error && <div className="text-red-500">{j.error}</div>}
                </div>
              ))}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
