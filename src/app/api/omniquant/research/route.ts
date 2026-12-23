import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireOwner, parseStrictJson } from "@/lib/api";
import {
  DEMO_MODE,
  runOmniQuantResearch,
  deduplicateNews,
  detectEvents,
  analyzeSectors,
  computeTechnicalIndicators,
  computeResearchScore,
  type ResearchOutput,
} from "@/lib/omniquant-research";

export const runtime = "nodejs";

const barSchema = z.object({
  ts: z.string().max(40),
  open: z.number().finite(),
  high: z.number().finite(),
  low: z.number().finite(),
  close: z.number().finite(),
  volume: z.number().finite(),
}).strict();

const newsItemSchema = z.object({
  headline: z.string().max(500),
  source: z.string().max(120),
  timestamp: z.string().max(60),
}).strict();

const bodySchema = z.object({
  symbols: z.array(z.string().trim().regex(/^[A-Za-z0-9._&^-]{1,20}$/)).min(1).max(50).optional(),
  barsData: z.record(z.string(), z.array(barSchema).max(5000)).optional(),
  newsItems: z.record(z.string(), z.array(newsItemSchema).max(500)).optional(),
}).strict();

export async function POST(req: NextRequest) {
  const denied = await requireOwner();
  if (denied) return denied;
  try {
    const parsed = await parseStrictJson(req, bodySchema);
    if (!parsed.ok) return parsed.response;
    const symbols: string[] = parsed.data.symbols || ["RELIANCE", "TCS"];
    const barsData = parsed.data.barsData || {};
    const newsItems = parsed.data.newsItems || {};

    const results: ResearchOutput[] = runOmniQuantResearch(symbols, barsData, newsItems);

    return NextResponse.json({
      ok: true,
      data: results,
      meta: {
        mode: DEMO_MODE ? "demo" : "production",
        timestamp: new Date().toISOString(),
        symbols_analyzed: symbols.length,
        provider: "omniquant-research",
      },
    });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error: "OMNIQUANT_RESEARCH_FAILED",
        detail: String(error),
      },
      { status: 500 }
    );
  }
}

export async function GET() {
  const denied = await requireOwner();
  if (denied) return denied;
  return NextResponse.json({
    ok: true,
    message: "OmniQuant Research Subsystem for Alpha OS",
    mode: DEMO_MODE ? "demo" : "production",
    endpoints: {
      POST: "Run research workflow for specified symbols",
      GET: "This status endpoint",
    },
    capabilities: [
      "news_deduplication",
      "event_detection",
      "sector_analysis",
      "technical_indicators",
      "research_scoring",
      "historical_event_studies",
    ],
    version: "1.0.0",
  });
}
