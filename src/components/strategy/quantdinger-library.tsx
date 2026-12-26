"use client";

import { useEffect, useState } from "react";

type Strategy = { strategy_id?: string; name?: string; family?: string; timeframe?: string; original_market?: string; compiler_status?: string };
type Indicator = { name?: string; chart_only?: boolean };

export function QuantDingerLibrary() {
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch("/api/strategies/quantdinger?limit=25")
      .then((r) => r.json())
      .then((j) => { setData(j); setLoading(false); })
      .catch((e) => { setError(String(e)); setLoading(false); });
  }, []);

  if (loading) return <div className="p-6">Loading QuantDinger inventory…</div>;
  if (error) return <div className="p-6 text-red-500">{error}</div>;
  if (!data?.ok) return <div className="p-6 text-red-500">{data?.error || "Failed to load"}</div>;

  const d = data.data;
  return (
    <div className="p-6 space-y-4">
      <h1 className="text-2xl font-semibold">QuantDinger Strategy Library (discovery only)</h1>
      <p className="text-sm text-muted-foreground">
        Status: metadata-only. No QuantDinger strategy is executable yet. Total strategies: {d.counts?.strategies}, indicators: {d.counts?.indicators}, MCP tools: {d.counts?.mcp_tools}.
      </p>
      <h2 className="text-lg font-medium">Strategies (first 25)</h2>
      <table className="w-full text-sm border">
        <thead><tr><th className="border p-1">Name</th><th className="border p-1">Family</th><th className="border p-1">Timeframe</th><th className="border p-1">Market</th></tr></thead>
        <tbody>
          {(d.strategies || []).map((s: Strategy, i: number) => (
            <tr key={i}><td className="border p-1">{s.name}</td><td className="border p-1">{s.family}</td><td className="border p-1">{s.timeframe}</td><td className="border p-1">{s.original_market}</td></tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}