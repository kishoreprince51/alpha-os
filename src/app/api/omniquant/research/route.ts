import { NextRequest, NextResponse } from "next/server";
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

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const symbols: string[] = body.symbols || ["RELIANCE", "TCS"];
    const barsData: Record<string, any[]> = body.barsData || {};
    const newsItems: Record<string, any[]> = body.newsItems || {};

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

export async function GET(req: NextRequest) {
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