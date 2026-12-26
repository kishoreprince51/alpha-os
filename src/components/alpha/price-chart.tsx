"use client";

import * as React from "react";
import { createChart, CandlestickSeries, HistogramSeries, AreaSeries, LineSeries, LineStyle, ColorType, type IChartApi } from "lightweight-charts";

export type Bar = { ts: string; o: number; h: number; l: number; c: number; v: number };
export type ChartOverlay = { key: string; values: (number | null)[]; color: string; title?: string; width?: 1 | 2 | 3 };
export type ChartLevel = { price: number; color?: string; title?: string };

const toTime = (ts: string) => Math.floor(new Date(ts).getTime() / 1000) as any;

/** Candlestick chart with mandatory TradingView attribution (Apache-2.0 clause).
 *  Optional indicator overlays (same-price lines) and horizontal price levels. */
export function PriceChart({
  bars,
  height = 320,
  title,
  overlays = [],
  levels = [],
}: {
  bars: Bar[];
  height?: number;
  title?: string;
  overlays?: ChartOverlay[];
  levels?: ChartLevel[];
}) {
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
      .map((b) => ({ time: toTime(b.ts), open: b.o, high: b.h, low: b.l, close: b.c }))
      .sort((a, b) => a.time - b.time);
    const vdata = bars.slice().map((b) => ({ time: toTime(b.ts), value: b.v, color: b.c >= b.o ? "rgba(16,185,129,0.35)" : "rgba(239,68,68,0.35)" })).sort((a, b) => a.time - b.time);
    candles.setData(data);
    volume.setData(vdata);

    // Indicator overlays: line series aligned to bar timestamps; nulls skipped.
    for (const overlay of overlays) {
      if (!overlay.values || overlay.values.length === 0) continue;
      const line = chart.addSeries(LineSeries, {
        color: overlay.color,
        lineWidth: overlay.width ?? 1,
        priceLineVisible: false,
        lastValueVisible: false,
        title: overlay.title ?? overlay.key,
      });
      const points: Array<{ time: any; value: number }> = [];
      const n = Math.min(bars.length, overlay.values.length);
      for (let i = 0; i < n; i++) {
        const v = overlay.values[i];
        if (v == null || !Number.isFinite(v)) continue;
        points.push({ time: toTime(bars[i].ts), value: v });
      }
      if (points.length) line.setData(points.sort((a, b) => a.time - b.time));
    }

    // Horizontal levels (drawing: price line). Never fabricated prices — user adds them.
    for (const level of levels) {
      if (!Number.isFinite(level.price)) continue;
      candles.createPriceLine({
        price: level.price,
        color: level.color ?? "#38bdf8",
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: level.title ?? "",
      });
    }

    chart.timeScale().fitContent();
    return () => { chart.remove(); chartRef.current = null; };
  }, [bars, height, overlays, levels]);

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
