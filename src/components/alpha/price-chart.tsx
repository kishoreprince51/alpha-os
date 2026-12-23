"use client";

import * as React from "react";
import { createChart, CandlestickSeries, HistogramSeries, AreaSeries, ColorType, type IChartApi } from "lightweight-charts";

export type Bar = { ts: string; o: number; h: number; l: number; c: number; v: number };

/** Candlestick chart with mandatory TradingView attribution (Apache-2.0 clause). */
export function PriceChart({ bars, height = 320, title }: { bars: Bar[]; height?: number; title?: string }) {
  const ref = React.useRef<HTMLDivElement>(null);
  const chartRef = React.useRef<IChartApi | null>(null);

  React.useEffect(() => {
    if (!ref.current) return;
    const chart = createChart(ref.current, {
      height,
      layout: {
        background: { type: ColorType.Solid, color: "transparent" },
        textColor: "#888990",
        fontSize: 11,
      },
      grid: {
        vertLines: { color: "rgba(128,128,128,0.08)" },
        horzLines: { color: "rgba(128,128,128,0.08)" },
      },
      rightPriceScale: { borderColor: "rgba(128,128,128,0.15)" },
      timeScale: { borderColor: "rgba(128,128,128,0.15)", timeVisible: true },
      autoSize: true,
    });
    chartRef.current = chart;
    const candles = chart.addSeries(CandlestickSeries, {
      upColor: "#10b981", downColor: "#ef4444", borderVisible: false,
      wickUpColor: "#10b981", wickDownColor: "#ef4444",
    });
    const volume = chart.addSeries(HistogramSeries, { priceFormat: { type: "volume" }, priceScaleId: "vol" });
    chart.priceScale("vol").applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
    const data = bars
      .slice()
      .map((b) => ({ time: Math.floor(new Date(b.ts).getTime() / 1000) as any, open: b.o, high: b.h, low: b.l, close: b.c }))
      .sort((a, b) => a.time - b.time);
    const vdata = bars.slice().map((b) => ({ time: Math.floor(new Date(b.ts).getTime() / 1000) as any, value: b.v, color: b.c >= b.o ? "rgba(16,185,129,0.35)" : "rgba(239,68,68,0.35)" })).sort((a, b) => a.time - b.time);
    candles.setData(data);
    volume.setData(vdata);
    chart.timeScale().fitContent();
    return () => { chart.remove(); chartRef.current = null; };
  }, [bars, height]);

  return (
    <div>
      <div ref={ref} style={{ width: "100%", height }} />
      <div className="flex items-center justify-between px-1 mt-1">
        <span className="text-[10px] text-muted-foreground">{title}</span>
        <a
          href="https://www.tradingview.com/"
          target="_blank"
          rel="noopener noreferrer"
          className="text-[10px] text-muted-foreground hover:text-foreground transition-colors"
        >
          Charting by TradingView (attribution required by license)
        </a>
      </div>
    </div>
  );
}

/** Gradient area chart for equity curves. */
export function LineChart({ points, height = 220, title }: { points: { ts: string; value: number }[]; height?: number; title?: string }) {
  const ref = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (!ref.current) return;
    const chart = createChart(ref.current, {
      height,
      layout: { background: { type: ColorType.Solid, color: "transparent" }, textColor: "#888990", fontSize: 11 },
      grid: { vertLines: { color: "rgba(128,128,128,0.08)" }, horzLines: { color: "rgba(128,128,128,0.08)" } },
      rightPriceScale: { borderColor: "rgba(128,128,128,0.15)", scaleMargins: { top: 0.12, bottom: 0.08 } },
      timeScale: { borderColor: "rgba(128,128,128,0.15)", timeVisible: true, minBarSpacing: 2 },
      crosshair: {
        vertLine: { color: "rgba(16,185,129,0.4)", labelBackgroundColor: "#10b981" },
        horzLine: { color: "rgba(16,185,129,0.4)", labelBackgroundColor: "#10b981" },
      },
      autoSize: true,
    });
    const series = chart.addSeries(AreaSeries, {
      lineColor: "#10b981",
      topColor: "rgba(16,185,129,0.28)",
      bottomColor: "rgba(16,185,129,0.02)",
      lineWidth: 2,
      priceFormat: { type: "price", precision: 0, minMove: 1 },
    });
    const data = points.slice().map((p) => ({ time: Math.floor(new Date(p.ts).getTime() / 1000) as any, value: p.value })).sort((a, b) => a.time - b.time);
    series.setData(data);
    chart.timeScale().fitContent();
    return () => chart.remove();
  }, [points, height]);
  return (
    <div>
      <div ref={ref} style={{ width: "100%", height }} />
      <div className="flex items-center justify-between px-1 mt-1">
        <span className="text-[10px] text-muted-foreground">{title}</span>
        <span className="text-[10px] text-muted-foreground/60">Charting by TradingView lightweight-charts</span>
      </div>
    </div>
  );
}
