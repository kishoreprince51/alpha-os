"use client";

/**
 * Trading Terminal — Phase 1 professional trading workspace.
 *
 * Panels: watchlist (left) · chart workspace (center) · order ticket (right)
 *         · unified blotter below (orders / positions / trades).
 *
 * Data comes ONLY from existing backend APIs:
 *   /api/market-lab/overview  — stored instruments, watchlist, session status
 *   /api/market-lab/symbol    — stored bars, metrics, indicator snapshot
 *   /api/paper/portfolio      — paper account and positions
 *   /api/paper/orders         — paper orders (GET list, POST submit)
 *   /api/paper/journal        — closed paper trades
 *   /api/paper/estimate       — deterministic engine charge estimate
 *   /api/risk                 — risk config, kill switch, daily loss state
 *
 * Chart overlays (SMA, Bollinger, VWAP) and RSI/MACD are computed locally from
 * the stored bars (pure formulas, no look-ahead). Horizontal levels are user
 * drawings saved per symbol in localStorage. No tick data, order-book depth or
 * historical prices are fabricated. Live trading is disabled in code.
 */
import * as React from "react";
import { api, fmt, NoticeBox, SimBadge, Sparkline, pnlCls } from "./shared";
import { PriceChart, type Bar, type ChartOverlay, type ChartLevel } from "./price-chart";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import {
  Activity, AlertTriangle, CheckCircle2, Download, Plus, RefreshCw, Search,
  ShieldAlert, ShieldCheck, Trash2, TrendingDown, TrendingUp, XCircle,
} from "lucide-react";
import { sma, bollinger, vwap, rsi, macd, lastValue } from "@/lib/indicators";

/* ── types ─────────────────────────────────────────────────────────────── */
type OverviewStock = {
  symbol: string; name: string; exchange: string; segment: string; sector: string;
  ltp: number | null; changePct: number | null; available: boolean; source?: string | null;
  volume?: number | null; hasFno?: boolean;
};
type SymbolDetail = {
  instrument: { symbol: string; name: string; exchange: string; segment: string; sector?: string | null; hasFno?: boolean; lotSize?: number | null };
  metrics: {
    ltp: number | null; prevClose: number | null; change: number | null; changePct: number | null;
    dayHigh: number | null; dayLow: number | null; volume: number | null; sma50: number | null;
    above50: boolean | null; high52: number | null; low52: number | null; lastBarTs: string | null; source: string | null;
  };
  dailyBars: Bar[];
  intradayBars: Bar[];
  indicators: { ok: boolean; data?: { snapshot?: Record<string, unknown>; barsUsed?: number }; error?: { code?: string; message?: string } };
  note?: string;
};
type PositionRow = { symbol: string; qty: number; avgPrice: number; last: number; marketValue: number; unrealizedPnl: number };
type OrderRow = {
  id: string; symbol: string; side: string; qty: number; filledQty: number; orderType: string;
  status: string; fillPrice: number | null; placedAt: string; charges?: { total?: number } | number | null;
};
type TradeRow = {
  id: string; symbol: string; side: string; qty: number; entryPrice: number; exitPrice: number;
  pnl: number; charges: number; exitReason: string; exitAt: string;
};

/* ── persisted workspace config ────────────────────────────────────────── */
type IndicatorKey = "sma20" | "sma50" | "sma200" | "bb" | "vwap" | "rsi" | "macd";
type TerminalConfig = {
  preset: string;
  timeframe: "1d" | "5m";
  indicators: Record<IndicatorKey, boolean>;
  leftWidth: number;
  rightWidth: number;
  collapsed: { left: boolean; right: boolean };
};
const CONFIG_KEY = "alpha-terminal-config";
const WATCHLISTS_KEY = "alpha-watchlists";
const LEVELS_KEY = "alpha-chart-levels";

const PRESETS: Record<string, {
  label: string; note: string; timeframe: "1d" | "5m";
  indicators: Record<IndicatorKey, boolean>; orderType: "MARKET" | "LIMIT"; validity: "DAY" | "GTC";
}> = {
  intraday: {
    label: "Intraday", note: "5-minute bars · SMA20 · VWAP · RSI", timeframe: "5m",
    indicators: { sma20: true, sma50: false, sma200: false, bb: false, vwap: true, rsi: true, macd: false },
    orderType: "MARKET", validity: "DAY",
  },
  scalping: {
    label: "Scalping", note: "5-minute bars · SMA20 · Bollinger · VWAP · RSI", timeframe: "5m",
    indicators: { sma20: true, sma50: false, sma200: false, bb: true, vwap: true, rsi: true, macd: false },
    orderType: "MARKET", validity: "DAY",
  },
  swing: {
    label: "Swing", note: "Daily bars · SMA50/200 · RSI · MACD", timeframe: "1d",
    indicators: { sma20: false, sma50: true, sma200: true, bb: false, vwap: false, rsi: true, macd: true },
    orderType: "MARKET", validity: "GTC",
  },
  options: {
    label: "Options", note: "Daily bars · SMA20 · Bollinger · RSI (equity paper ticket only)", timeframe: "1d",
    indicators: { sma20: true, sma50: false, sma200: false, bb: true, vwap: false, rsi: true, macd: false },
    orderType: "MARKET", validity: "DAY",
  },
  research: {
    label: "Research", note: "Daily bars · all indicators · LIMIT · GTC", timeframe: "1d",
    indicators: { sma20: true, sma50: true, sma200: true, bb: true, vwap: true, rsi: true, macd: true },
    orderType: "LIMIT", validity: "GTC",
  },
};

const DEFAULT_CONFIG: TerminalConfig = {
  preset: "swing",
  timeframe: "1d",
  indicators: { ...PRESETS.swing.indicators },
  leftWidth: 272,
  rightWidth: 356,
  collapsed: { left: false, right: false },
};

const INDICATOR_LABELS: Record<IndicatorKey, string> = {
  sma20: "SMA 20", sma50: "SMA 50", sma200: "SMA 200",
  bb: "Bollinger (20,2)", vwap: "VWAP", rsi: "RSI 14", macd: "MACD (12,26,9)",
};

type Watchlist = { id: string; name: string; symbols: string[] };
type Level = { price: number; color: string; title: string };

const LEVEL_COLORS = ["#38bdf8", "#f59e0b", "#a78bfa", "#34d399", "#f472b6"];

function csvEscape(v: unknown): string {
  const s = v == null ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
function downloadCsv(filename: string, rows: Record<string, unknown>[]) {
  if (!rows.length) return;
  const headers = Object.keys(rows[0]);
  const body = [headers.join(","), ...rows.map((r) => headers.map((h) => csvEscape(r[h])).join(","))].join("\n");
  const blob = new Blob([body], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function Divider({ onPointerDown, onPointerMove, onPointerUp, label }: {
  onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => void;
  onPointerMove: (e: React.PointerEvent<HTMLDivElement>) => void;
  onPointerUp: (e: React.PointerEvent<HTMLDivElement>) => void;
  label: string;
}) {
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      className="hidden w-1.5 cursor-col-resize select-none items-center justify-center rounded-full bg-transparent hover:bg-primary/25 lg:flex"
    >
      <span className="h-8 w-0.5 rounded-full bg-border" />
    </div>
  );
}

function SidePill({ side }: { side: string }) {
  const buy = side === "BUY";
  return (
    <Badge
      variant="outline"
      className={buy
        ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300 text-[9px] font-bold tracking-widest"
        : "border-red-500/50 bg-red-500/10 text-red-600 dark:text-red-400 text-[9px] font-bold tracking-widest"}
    >{side}</Badge>
  );
}

export function TradingTerminal({
  initialSymbol,
  onOpenPaper,
}: {
  initialSymbol?: string;
  onOpenPaper?: () => void;
}) {
  const { toast } = useToast();

  /* ── persisted workspace config / watchlists / levels ── */
  const [config, setConfig] = React.useState<TerminalConfig>(DEFAULT_CONFIG);
  const [watchlists, setWatchlists] = React.useState<Watchlist[]>([{ id: "default", name: "My Watchlist", symbols: [] }]);
  const [watchlistId, setWatchlistId] = React.useState("default");
  const [levelsMap, setLevelsMap] = React.useState<Record<string, Level[]>>({});
  const [hydrated, setHydrated] = React.useState(false);

  /* ── market data ── */
  const [overview, setOverview] = React.useState<any>(null);
  const [overviewError, setOverviewError] = React.useState<string | null>(null);
  const [filter, setFilter] = React.useState("");
  const [wlSort, setWlSort] = React.useState<"default" | "change" | "symbol">("default");
  const [newListName, setNewListName] = React.useState("");

  const [symbol, setSymbol] = React.useState<string>(initialSymbol?.toUpperCase() ?? "");
  const [detail, setDetail] = React.useState<SymbolDetail | null>(null);
  const [detailError, setDetailError] = React.useState<string | null>(null);
  const [detailLoading, setDetailLoading] = React.useState(false);

  const [portfolio, setPortfolio] = React.useState<any>(null);
  const [risk, setRisk] = React.useState<any>(null);
  const [orders, setOrders] = React.useState<OrderRow[]>([]);
  const [trades, setTrades] = React.useState<TradeRow[]>([]);
  const [accountError, setAccountError] = React.useState<string | null>(null);

  /* ── blotter ── */
  const [blotterTab, setBlotterTab] = React.useState<"orders" | "positions" | "trades">("orders");
  const [blotterFilter, setBlotterFilter] = React.useState("");
  const [blotterStatus, setBlotterStatus] = React.useState("ALL");

  /* ── order ticket ── */
  const [side, setSide] = React.useState<"BUY" | "SELL">("BUY");
  const [qty, setQty] = React.useState("10");
  const [orderType, setOrderType] = React.useState<"MARKET" | "LIMIT">("MARKET");
  const [product, setProduct] = React.useState<"INTRADAY" | "DELIVERY">("INTRADAY");
  const [limitPrice, setLimitPrice] = React.useState("");
  const [stopLoss, setStopLoss] = React.useState("");
  const [target, setTarget] = React.useState("");
  const [validity, setValidity] = React.useState<"DAY" | "GTC">("DAY");
  const [confirming, setConfirming] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [result, setResult] = React.useState<{ kind: "ok" | "err"; title: string; detail: string } | null>(null);

  /* ── charge estimate ── */
  const [estimate, setEstimate] = React.useState<any>(null);
  const [estimateError, setEstimateError] = React.useState<string | null>(null);
  const [estimateLoading, setEstimateLoading] = React.useState(false);

  /* ── drawing levels input ── */
  const [newLevel, setNewLevel] = React.useState("");

  /* ── hydrate persisted workspace state from localStorage (after all state hooks) ── */
  React.useEffect(() => {
    try {
      const rawCfg = window.localStorage.getItem(CONFIG_KEY);
      if (rawCfg) {
        const parsed = JSON.parse(rawCfg);
        queueMicrotask(() => setConfig({
          ...DEFAULT_CONFIG,
          ...parsed,
          indicators: { ...DEFAULT_CONFIG.indicators, ...(parsed.indicators ?? {}) },
          collapsed: { ...DEFAULT_CONFIG.collapsed, ...(parsed.collapsed ?? {}) },
        }));
      }
      const rawWl = window.localStorage.getItem(WATCHLISTS_KEY);
      if (rawWl) {
        const parsed = JSON.parse(rawWl);
        if (Array.isArray(parsed) && parsed.length) queueMicrotask(() => setWatchlists(parsed));
      }
      const rawLv = window.localStorage.getItem(LEVELS_KEY);
      if (rawLv) {
        const parsed = JSON.parse(rawLv);
        if (parsed && typeof parsed === "object") queueMicrotask(() => setLevelsMap(parsed));
      }
      const savedSymbol = window.localStorage.getItem("alpha-terminal-symbol");
      if (!initialSymbol && savedSymbol) queueMicrotask(() => setSymbol((prev) => prev || savedSymbol));
      const savedList = window.localStorage.getItem("alpha-terminal-watchlist");
      if (savedList) queueMicrotask(() => setWatchlistId(savedList));
    } catch { /* corrupted storage falls back to defaults */ }
    queueMicrotask(() => setHydrated(true));
  }, [initialSymbol]);

  /* ── persist workspace preferences (debounced) ── */
  React.useEffect(() => {
    if (!hydrated) return;
    const t = setTimeout(() => {
      try {
        window.localStorage.setItem(CONFIG_KEY, JSON.stringify(config));
        window.localStorage.setItem(WATCHLISTS_KEY, JSON.stringify(watchlists));
        window.localStorage.setItem(LEVELS_KEY, JSON.stringify(levelsMap));
      } catch { /* storage may be unavailable */ }
    }, 300);
    return () => clearTimeout(t);
  }, [config, watchlists, levelsMap, hydrated]);

  /* ── loaders ── */
  const loadOverview = React.useCallback(() => {
    api<any>("/api/market-lab/overview")
      .then((d) => { setOverview(d); setOverviewError(null); })
      .catch((e: unknown) => setOverviewError(e instanceof Error ? e.message : String(e)));
  }, []);
  const loadAccount = React.useCallback(() => {
    Promise.allSettled([
      api<any>("/api/paper/portfolio"),
      api<any>("/api/risk"),
      api<any>("/api/paper/orders"),
      api<any>("/api/paper/journal"),
    ]).then(([p, r, o, t]) => {
      if (p.status === "fulfilled") setPortfolio(p.value);
      if (r.status === "fulfilled") setRisk(r.value);
      if (o.status === "fulfilled") setOrders(o.value.orders ?? []);
      if (t.status === "fulfilled") setTrades(t.value.journal ?? []);
      if (p.status === "rejected" && r.status === "rejected") {
        setAccountError(p.reason instanceof Error ? p.reason.message : String(p.reason));
      } else setAccountError(null);
    });
  }, []);

  React.useEffect(() => {
    queueMicrotask(() => { loadOverview(); loadAccount(); });
    const t = setInterval(() => { loadOverview(); loadAccount(); }, 60_000);
    return () => clearInterval(t);
  }, [loadOverview, loadAccount]);

  React.useEffect(() => {
    if (initialSymbol) queueMicrotask(() => setSymbol(initialSymbol.toUpperCase()));
  }, [initialSymbol]);

  /* seed default watchlist symbols from the server watchlist once */
  React.useEffect(() => {
    if (!overview || !hydrated) return;
    const serverSyms: string[] = (overview.watchlist ?? []).map((w: any) => w.symbol).filter(Boolean);
    if (!serverSyms.length) return;
    queueMicrotask(() => setWatchlists((prev) => {
      const first = prev[0];
      if (first && first.symbols.length === 0) {
        return prev.map((l, idx) => (idx === 0 ? { ...l, symbols: serverSyms } : l));
      }
      return prev;
    }));
  }, [overview, hydrated]);

  /* symbol detail (debounced) */
  React.useEffect(() => {
    const s = symbol.trim().toUpperCase();
    if (!s) { queueMicrotask(() => { setDetail(null); setDetailError(null); }); return; }
    let active = true;
    queueMicrotask(() => { setDetailLoading(true); setDetailError(null); });
    const timer = window.setTimeout(() => {
      api<SymbolDetail>(`/api/market-lab/symbol?symbol=${encodeURIComponent(s)}`)
        .then((d) => { if (active) { setDetail(d); setDetailLoading(false); } })
        .catch((e: unknown) => {
          if (active) {
            setDetail(null);
            setDetailError(e instanceof Error ? e.message : String(e));
            setDetailLoading(false);
          }
        });
    }, 320);
    return () => { active = false; window.clearTimeout(timer); };
  }, [symbol]);

  const timeframe = config.timeframe;
  const chartBars = React.useMemo<Bar[]>(
    () => (timeframe === "1d" ? (detail?.dailyBars ?? []) : (detail?.intradayBars ?? [])),
    [detail, timeframe],
  );

  const ind = React.useMemo(() => {
    const closes = chartBars.map((b) => b.c);
    return {
      sma20: sma(closes, 20),
      sma50: sma(closes, 50),
      sma200: sma(closes, 200),
      bb: bollinger(closes, 20, 2),
      vwap: vwap(chartBars),
      rsi14: rsi(closes, 14),
      macd: macd(closes, 12, 26, 9),
    };
  }, [chartBars]);

  const flags = config.indicators;
  const overlays = React.useMemo<ChartOverlay[]>(() => {
    const out: ChartOverlay[] = [];
    if (flags.sma20) out.push({ key: "sma20", values: ind.sma20, color: "#38bdf8", title: "SMA 20" });
    if (flags.sma50) out.push({ key: "sma50", values: ind.sma50, color: "#f59e0b", title: "SMA 50" });
    if (flags.sma200) out.push({ key: "sma200", values: ind.sma200, color: "#a78bfa", title: "SMA 200" });
    if (flags.bb) {
      out.push({ key: "bb-upper", values: ind.bb.upper, color: "#22d3ee", title: "BB Upper" });
      out.push({ key: "bb-lower", values: ind.bb.lower, color: "#22d3ee", title: "BB Lower" });
    }
    if (flags.vwap) out.push({ key: "vwap", values: ind.vwap, color: "#f472b6", title: "VWAP" });
    return out;
  }, [flags, ind]);

  const symUpper = symbol.trim().toUpperCase();
  React.useEffect(() => {
    if (!hydrated) return;
    const t = setTimeout(() => {
      try {
        if (symUpper) window.localStorage.setItem("alpha-terminal-symbol", symUpper);
        window.localStorage.setItem("alpha-terminal-watchlist", watchlistId);
      } catch { /* storage may be unavailable */ }
    }, 300);
    return () => clearTimeout(t);
  }, [symUpper, watchlistId, hydrated]);
  const symLevels = React.useMemo<Level[]>(() => (symUpper ? (levelsMap[symUpper] ?? []) : []), [levelsMap, symUpper]);
  const chartLevels = React.useMemo<ChartLevel[]>(
    () => symLevels.map((l) => ({ price: l.price, color: l.color, title: l.title })),
    [symLevels],
  );

  const ltp: number | null = detail?.metrics?.ltp ?? null;
  const qtyNum = Number(qty);
  const price = orderType === "LIMIT" && Number(limitPrice) > 0 ? Number(limitPrice) : ltp;
  const notional = price != null && price > 0 && Number.isInteger(qtyNum) && qtyNum > 0
    ? Math.round(price * qtyNum * 100) / 100
    : null;

  /* charge estimate (debounced) */
  React.useEffect(() => {
    if (!symUpper || !price || !(qtyNum > 0) || !Number.isInteger(qtyNum)) {
      queueMicrotask(() => { setEstimate(null); setEstimateError(null); setEstimateLoading(false); });
      return;
    }
    let active = true;
    queueMicrotask(() => { setEstimateLoading(true); setEstimateError(null); });
    const timer = window.setTimeout(() => {
      api<any>("/api/paper/estimate", {
        method: "POST",
        body: JSON.stringify({ side, qty: qtyNum, price, product, segment: "EQ" }),
      })
        .then((d) => { if (active) { setEstimate(d); setEstimateLoading(false); } })
        .catch((e: unknown) => {
          if (active) {
            setEstimate(null);
            setEstimateError(e instanceof Error ? e.message : String(e));
            setEstimateLoading(false);
          }
        });
    }, 380);
    return () => { active = false; window.clearTimeout(timer); };
  }, [symUpper, side, qtyNum, price, product]);

  /* ── derived trading state ── */
  const account = portfolio?.account;
  const availableCash: number | null = account?.cash ?? null;
  const riskCfg = risk?.config;
  const kill = !!riskCfg?.killSwitch;
  const tradingEnabled = riskCfg?.tradingEnabled === true;
  const riskBudget = riskCfg ? (Number(riskCfg.capital) * Number(riskCfg.maxRiskPerTradePct)) / 100 : null;
  const stopDistance = stopLoss && ltp ? Math.abs(ltp - Number(stopLoss)) : (ltp ? ltp * 0.02 : null);
  const suggestedQty = riskBudget != null && stopDistance && stopDistance > 0
    ? Math.max(1, Math.floor(riskBudget / stopDistance))
    : null;
  const cashOk = notional != null && availableCash != null ? notional <= availableCash : null;

  /* ── keyboard shortcuts (Ctrl/⌘+B, Ctrl/⌘+E, Ctrl/⌘+S) ── */
  React.useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey)) return;
      const k = event.key.toLowerCase();
      if (k === "b") {
        event.preventDefault();
        setConfig((c) => ({ ...c, collapsed: { ...c.collapsed, left: !c.collapsed.left } }));
      } else if (k === "e") {
        event.preventDefault();
        setConfig((c) => ({ ...c, collapsed: { ...c.collapsed, right: !c.collapsed.right } }));
      } else if (k === "s") {
        event.preventDefault();
        try {
          window.localStorage.setItem(CONFIG_KEY, JSON.stringify(config));
          window.localStorage.setItem(WATCHLISTS_KEY, JSON.stringify(watchlists));
          window.localStorage.setItem(LEVELS_KEY, JSON.stringify(levelsMap));
        } catch { /* ignore */ }
        toast({ title: "Workspace saved", description: `Preset ${PRESETS[config.preset]?.label ?? config.preset} · ${timeframe.toUpperCase()} · preferences stored in this browser.` });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [config, watchlists, levelsMap, timeframe, toast]);

  /* ── panel drag resize ── */
  const [drag, setDrag] = React.useState<{ side: "left" | "right"; x: number; w: number } | null>(null);
  const startDrag = (side: "left" | "right") => (e: React.PointerEvent<HTMLDivElement>) => {
    setDrag({ side, x: e.clientX, w: side === "left" ? config.leftWidth : config.rightWidth });
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ }
  };
  const onDragMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!drag) return;
    const dx = e.clientX - drag.x;
    const min = drag.side === "left" ? 220 : 300;
    const max = drag.side === "left" ? 440 : 540;
    const next = Math.min(max, Math.max(min, drag.w + (drag.side === "left" ? dx : -dx)));
    setConfig((c) => ({ ...c, [drag.side === "left" ? "leftWidth" : "rightWidth"]: next }));
  };
  const endDrag = () => { setDrag(null); };

  const columnsTemplate = React.useMemo(() => {
    const parts: string[] = [];
    if (!config.collapsed.left) parts.push(`${config.leftWidth}px`, "6px");
    parts.push("minmax(0,1fr)");
    if (!config.collapsed.right) parts.push("6px", `${config.rightWidth}px`);
    return parts.join(" ");
  }, [config.collapsed, config.leftWidth, config.rightWidth]);

  /* ── presets / reset ── */
  const applyPreset = (key: string) => {
    const p = PRESETS[key];
    if (!p) return;
    setConfig((c) => ({ ...c, preset: key, timeframe: p.timeframe, indicators: { ...p.indicators } }));
    setOrderType(p.orderType);
    setValidity(p.validity);
    setConfirming(false);
    setResult(null);
  };
  const resetWorkspace = () => {
    setConfig(DEFAULT_CONFIG);
    setOrderType("MARKET");
    setValidity("DAY");
    setConfirming(false);
    setResult(null);
    toast({ title: "Workspace reset", description: "Layout and indicators restored to defaults." });
  };

  /* ── watchlists ── */
  const activeList = watchlists.find((w) => w.id === watchlistId) ?? watchlists[0];
  const stockBySymbol = React.useMemo(() => {
    const map = new Map<string, OverviewStock>();
    for (const s of (overview?.stocks ?? []) as OverviewStock[]) map.set(s.symbol, s);
    for (const w of (overview?.watchlist ?? []) as OverviewStock[]) {
      if (!map.has(w.symbol)) map.set(w.symbol, { ...w, exchange: "NSE", segment: "EQ", sector: w.sector ?? "", volume: null });
    }
    return map;
  }, [overview]);

  const listRows = React.useMemo(() => {
    const syms = activeList?.symbols ?? [];
    const q = filter.trim().toLowerCase();
    let rows = syms.map((s) => stockBySymbol.get(s) ?? {
      symbol: s, name: s, exchange: "NSE", segment: "EQ", sector: "", ltp: null, changePct: null, available: false, volume: null,
    } as OverviewStock);
    if (q) rows = rows.filter((r) => r.symbol.toLowerCase().includes(q) || r.name.toLowerCase().includes(q));
    if (wlSort === "change") rows = rows.slice().sort((a, b) => (b.changePct ?? -1e9) - (a.changePct ?? -1e9));
    else if (wlSort === "symbol") rows = rows.slice().sort((a, b) => a.symbol.localeCompare(b.symbol));
    return rows;
  }, [activeList, stockBySymbol, filter, wlSort]);

  const addToActiveList = (sym: string) => {
    const s = sym.trim().toUpperCase();
    if (!s || !activeList) return;
    if (activeList.symbols.includes(s)) { toast({ title: `${s} already in ${activeList.name}` }); return; }
    setWatchlists((prev) => prev.map((l) => (l.id === activeList.id ? { ...l, symbols: [...l.symbols, s] } : l)));
    toast({ title: `Added ${s} to ${activeList.name}` });
  };
  const removeFromList = (sym: string) => {
    if (!activeList) return;
    setWatchlists((prev) => prev.map((l) => (l.id === activeList.id ? { ...l, symbols: l.symbols.filter((x) => x !== sym) } : l)));
  };
  const createList = () => {
    const name = newListName.trim();
    if (!name) return;
    const id = `wl-${Date.now()}`;
    setWatchlists((prev) => [...prev, { id, name: name.slice(0, 40), symbols: [] }]);
    setWatchlistId(id);
    setNewListName("");
  };
  const deleteList = () => {
    if (!activeList || watchlists.length <= 1) return;
    const next = watchlists.filter((l) => l.id !== activeList.id);
    setWatchlists(next);
    setWatchlistId(next[0].id);
  };

  /* ── chart levels (drawing) ── */
  const addLevel = () => {
    const p = Number(newLevel);
    if (!symUpper || !Number.isFinite(p) || p <= 0) return;
    setLevelsMap((prev) => {
      const list = prev[symUpper] ?? [];
      const level: Level = { price: p, color: LEVEL_COLORS[list.length % LEVEL_COLORS.length], title: `L${list.length + 1}` };
      return { ...prev, [symUpper]: [...list, level] };
    });
    setNewLevel("");
  };
  const removeLevel = (index: number) => {
    if (!symUpper) return;
    setLevelsMap((prev) => ({ ...prev, [symUpper]: (prev[symUpper] ?? []).filter((_, i) => i !== index) }));
  };

  /* ── order flow ── */
  const requestConfirm = () => {
    if (!symUpper || !(qtyNum > 0) || !Number.isInteger(qtyNum)) return;
    setResult(null);
    setConfirming(true);
  };

  const submit = async () => {
    if (!symUpper) return;
    setBusy(true);
    setConfirming(false);
    setResult(null);
    try {
      const body: Record<string, unknown> = {
        symbol: symUpper,
        side,
        qty: qtyNum,
        orderType,
        product,
        validity,
      };
      if (orderType === "LIMIT") body.limitPrice = Number(limitPrice);
      if (stopLoss) body.stopLossPrice = Number(stopLoss);
      if (target) body.targetPrice = Number(target);
      const res = await api<any>("/api/paper/orders", { method: "POST", body: JSON.stringify(body) });
      if (res.fill) {
        const fill = res.fill;
        setResult({
          kind: "ok",
          title: "SIMULATED fill",
          detail: `${side} ${fill.filled_qty ?? qtyNum} × ${symUpper} @ ₹${fill.fill_price ?? "—"} · slippage ₹${fill.slippage_rs ?? 0} · charges ₹${fill.charges?.total ?? fill.charges ?? "—"}`,
        });
        toast({
          title: "SIMULATED fill",
          description: `${symUpper} ${side} ${fill.filled_qty ?? qtyNum} @ ₹${fill.fill_price ?? "—"} (paper only)`,
        });
      } else {
        setResult({
          kind: "ok",
          title: `${orderType} order OPEN`,
          detail: `${side} ${qtyNum} × ${symUpper} — pending paper order created (product ${product}, validity ${validity}).`,
        });
        toast({ title: `${orderType} order OPEN`, description: `${side} ${qtyNum} × ${symUpper} — pending order (paper).` });
      }
      loadAccount();
    } catch (e: unknown) {
      const err = e as Error & { code?: string };
      setResult({
        kind: "err",
        title: `ORDER REJECTED — ${err.code ?? "ERROR"}`,
        detail: err.message,
      });
      toast({
        title: err.code === "CAPITAL_BLOCKED" ? "CAPITAL LIMIT — order rejected" : `Blocked: ${err.code ?? "ERROR"}`,
        description: err.message,
        variant: "destructive" as any,
      });
    }
    setBusy(false);
  };

  /* ── blotter rows ── */
  const filteredOrders = React.useMemo(() => {
    const q = blotterFilter.trim().toLowerCase();
    return orders.filter((o) => {
      if (blotterStatus !== "ALL" && o.status !== blotterStatus) return false;
      if (q && !(`${o.symbol} ${o.side} ${o.orderType}`.toLowerCase().includes(q))) return false;
      return true;
    });
  }, [orders, blotterFilter, blotterStatus]);
  const filteredPositions = React.useMemo(() => {
    const q = blotterFilter.trim().toLowerCase();
    const rows = (portfolio?.positions ?? []) as PositionRow[];
    return q ? rows.filter((p) => p.symbol.toLowerCase().includes(q)) : rows;
  }, [portfolio, blotterFilter]);
  const filteredTrades = React.useMemo(() => {
    const q = blotterFilter.trim().toLowerCase();
    return trades.filter((t) => !q || `${t.symbol} ${t.side} ${t.exitReason}`.toLowerCase().includes(q));
  }, [trades, blotterFilter]);

  const exportBlotter = () => {
    if (blotterTab === "orders") {
      downloadCsv("alpha-os-orders.csv", filteredOrders.map((o) => ({
        id: o.id, symbol: o.symbol, side: o.side, orderType: o.orderType, qty: o.qty,
        filledQty: o.filledQty, status: o.status, fillPrice: o.fillPrice, placedAt: o.placedAt,
      })));
    } else if (blotterTab === "positions") {
      downloadCsv("alpha-os-positions.csv", filteredPositions.map((p) => ({
        symbol: p.symbol, qty: p.qty, avgPrice: p.avgPrice, last: p.last,
        marketValue: p.marketValue, unrealizedPnl: p.unrealizedPnl,
      })));
    } else {
      downloadCsv("alpha-os-trades.csv", filteredTrades.map((t) => ({
        id: t.id, symbol: t.symbol, side: t.side, qty: t.qty, entryPrice: t.entryPrice,
        exitPrice: t.exitPrice, pnl: t.pnl, charges: t.charges, exitReason: t.exitReason, exitAt: t.exitAt,
      })));
    }
  };

  const rsiSeries = React.useMemo(() => ind.rsi14.filter((v): v is number => v != null).slice(-48), [ind]);
  const macdHistSeries = React.useMemo(() => ind.macd.histogram.filter((v): v is number => v != null).slice(-48), [ind]);
  const rsiLast = lastValue(ind.rsi14);
  const macdHistLast = lastValue(ind.macd.histogram);
  const macdLineLast = lastValue(ind.macd.line);
  const macdSignalLast = lastValue(ind.macd.signal);

  const indicatorActive = (Object.keys(flags) as IndicatorKey[]).filter((k) => flags[k]);

  return (
    <div className="space-y-4">
      {/* header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="text-[10px] font-bold uppercase tracking-[0.18em] text-primary/80">TRADING TERMINAL</div>
          <h1 className="text-xl font-semibold tracking-tight">Paper Trading Workstation</h1>
          <p className="mt-1 max-w-3xl text-[12px] text-muted-foreground leading-relaxed">
            Watchlist, multi-timeframe chart, order ticket, blotter and risk checks on stored Alpha OS market data.
            Every order is a <b>SIMULATED paper fill</b> checked by the deterministic risk engine. Live trading is disabled in code.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline" className="text-[9px] font-bold tracking-widest border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300">PAPER · LIVE DISABLED</Badge>
          {overview?.session && (
            <Badge variant="outline" className="text-[9px] font-semibold tracking-widest text-muted-foreground">
              {overview.session.label ?? overview.session.status}
            </Badge>
          )}
          {overview?.meta?.dataLabel && (
            <Badge variant="outline" className="text-[9px] font-semibold tracking-widest border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-300">
              DATA: {overview.meta.dataLabel}
            </Badge>
          )}
          <Button variant="outline" size="sm" onClick={() => { loadOverview(); loadAccount(); }} className="gap-1.5">
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </Button>
          {onOpenPaper && <Button variant="outline" size="sm" onClick={onOpenPaper}>All paper controls</Button>}
        </div>
      </div>

      {overviewError && <NoticeBox kind="warn">Market data unavailable: {overviewError}</NoticeBox>}
      {accountError && <NoticeBox kind="warn">Paper account state unavailable: {accountError}</NoticeBox>}
      {kill && (
        <NoticeBox kind="warn">
          <b>KILL SWITCH ENGAGED:</b> {riskCfg?.killSwitchReason ?? "trading halted"} — paper orders will be rejected. Risk Centre → Risk Management to lift with confirmation.
        </NoticeBox>
      )}

      {/* workspace toolbar: presets, save/reset, panel toggles */}
      <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-card/50 px-3 py-2">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Workspace</span>
        <div role="group" aria-label="Workspace presets" className="flex flex-wrap gap-1">
          {Object.entries(PRESETS).map(([key, p]) => (
            <button
              key={key}
              onClick={() => applyPreset(key)}
              aria-pressed={config.preset === key}
              title={p.note}
              className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${config.preset === key ? "border-primary/50 bg-primary/15 text-primary" : "text-muted-foreground hover:bg-accent/50"}`}
            >{p.label}</button>
          ))}
        </div>
        <span className="hidden text-[10px] text-muted-foreground xl:inline">{PRESETS[config.preset]?.note}</span>
        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          <Button variant="ghost" size="sm" className="h-7 text-[11px]" onClick={() => setConfig((c) => ({ ...c, collapsed: { ...c.collapsed, left: !c.collapsed.left } }))}>
            {config.collapsed.left ? "Show watchlist" : "Hide watchlist"}
          </Button>
          <Button variant="ghost" size="sm" className="h-7 text-[11px]" onClick={() => setConfig((c) => ({ ...c, collapsed: { ...c.collapsed, right: !c.collapsed.right } }))}>
            {config.collapsed.right ? "Show ticket" : "Hide ticket"}
          </Button>
          <Button variant="outline" size="sm" className="h-7 text-[11px]" onClick={resetWorkspace}>Reset layout</Button>
          <span className="hidden text-[10px] text-muted-foreground md:inline">Ctrl/⌘+B watchlist · Ctrl/⌘+E ticket · Ctrl/⌘+S save</span>
        </div>
      </div>

      {/* three-panel grid */}
      <div
        className="grid grid-cols-1 gap-3 lg:[grid-template-columns:var(--alpha-cols)] lg:items-start"
        style={{ ["--alpha-cols" as any]: columnsTemplate }}
      >
        {/* ── watchlist ── */}
        {!config.collapsed.left && (
          <Card className="min-w-0 overflow-hidden">
            <div className="border-b p-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="flex items-center gap-1.5 text-[12px] font-semibold"><Activity className="h-3.5 w-3.5 text-primary" /> Watchlists</h2>
                <span className="num text-[10px] text-muted-foreground">{listRows.length} symbols</span>
              </div>
              <div className="mt-2 flex items-center gap-1.5">
                <select
                  aria-label="Active watchlist"
                  value={activeList?.id ?? "default"}
                  onChange={(e) => setWatchlistId(e.target.value)}
                  className="h-8 min-w-0 flex-1 rounded-md border bg-background px-2 text-xs"
                >
                  {watchlists.map((l) => <option key={l.id} value={l.id}>{l.name} ({l.symbols.length})</option>)}
                </select>
                <Button variant="outline" size="sm" className="h-8 px-2 text-[11px]" onClick={() => addToActiveList(symUpper)} title="Add current symbol to this watchlist">
                  <Plus className="h-3 w-3" /> Add
                </Button>
                {watchlists.length > 1 && (
                  <Button variant="ghost" size="icon" className="h-8 w-8" onClick={deleteList} aria-label="Delete active watchlist" title="Delete list">
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                )}
              </div>
              <div className="mt-2 flex items-center gap-1.5">
                <div className="relative min-w-0 flex-1">
                  <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={filter}
                    onChange={(e) => setFilter(e.target.value)}
                    placeholder="Filter instruments…"
                    className="h-8 pl-7 text-xs"
                    aria-label="Filter watchlist"
                  />
                </div>
                <select
                  aria-label="Sort watchlist"
                  value={wlSort}
                  onChange={(e) => setWlSort(e.target.value as "default" | "change" | "symbol")}
                  className="h-8 rounded-md border bg-background px-1.5 text-[11px]"
                >
                  <option value="default">Sort: list</option>
                  <option value="change">Sort: % change</option>
                  <option value="symbol">Sort: symbol</option>
                </select>
              </div>
            </div>
            <div className="max-h-[520px] overflow-y-auto">
              {!overview && !overviewError && <div className="p-4 text-xs text-muted-foreground">Loading stored instruments…</div>}
              {overview && listRows.length === 0 && (
                <div className="p-4 text-xs text-muted-foreground">
                  This watchlist is empty. Type a symbol in the order ticket or use the command palette, then press <b>Add</b>.
                </div>
              )}
              {listRows.map((r) => {
                const active = r.symbol === symUpper;
                return (
                  <div
                    key={r.symbol}
                    className={`group flex w-full items-center justify-between gap-2 border-b px-3 py-2 text-left transition-colors last:border-b-0 ${active ? "bg-primary/10" : "hover:bg-accent/50"}`}
                  >
                    <button onClick={() => { setSymbol(r.symbol); setResult(null); setConfirming(false); }} aria-current={active ? "true" : undefined} className="min-w-0 flex-1 text-left">
                      <div className="num truncate text-[12px] font-semibold">{r.symbol}</div>
                      <div className="truncate text-[10px] text-muted-foreground">{r.name}</div>
                    </button>
                    <div className="shrink-0 text-right">
                      {r.available && r.ltp != null ? (
                        <>
                          <div className="num text-[12px]">{fmt.inr(r.ltp, 2)}</div>
                          <div className={`num text-[10px] ${r.changePct == null ? "" : r.changePct >= 0 ? "text-emerald-500 dark:text-emerald-400" : "text-red-500 dark:text-red-400"}`}>
                            {fmt.pct(r.changePct, 2)}
                          </div>
                        </>
                      ) : (
                        <span className="text-[10px] text-muted-foreground">NO DATA</span>
                      )}
                    </div>
                    <button
                      onClick={() => removeFromList(r.symbol)}
                      aria-label={`Remove ${r.symbol} from watchlist`}
                      title="Remove from watchlist"
                      className="shrink-0 rounded p-1 text-muted-foreground/50 opacity-0 transition-opacity hover:text-destructive group-hover:opacity-100"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
            <div className="flex items-center gap-1.5 border-t p-2">
              <Input
                value={newListName}
                onChange={(e) => setNewListName(e.target.value)}
                placeholder="New watchlist name"
                className="h-7 text-[11px]"
                aria-label="New watchlist name"
              />
              <Button variant="outline" size="sm" className="h-7 px-2 text-[11px]" onClick={createList} disabled={!newListName.trim()}>Create list</Button>
            </div>
          </Card>
        )}
        {!config.collapsed.left && <Divider label="Resize watchlist panel" onPointerDown={startDrag("left")} onPointerMove={onDragMove} onPointerUp={endDrag} />}

        {/* ── chart workspace ── */}
        <div className="min-w-0 space-y-3">
          <Card className="min-w-0 overflow-hidden">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b p-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="num text-base font-semibold tracking-tight">{detail?.instrument?.symbol ?? (symUpper || "Select an instrument")}</h2>
                  {detail?.instrument?.name && <span className="truncate text-[12px] text-muted-foreground">{detail.instrument.name}</span>}
                  {detail?.instrument?.exchange && <Badge variant="outline" className="text-[9px] tracking-widest">{detail.instrument.exchange}</Badge>}
                  {detail?.instrument?.segment && <Badge variant="outline" className="text-[9px] tracking-widest text-muted-foreground">{detail.instrument.segment}</Badge>}
                  {detail?.instrument?.hasFno && <Badge variant="outline" className="text-[9px] tracking-widest border-cyan-500/40 text-cyan-600 dark:text-cyan-300">F&amp;O</Badge>}
                  {detail?.metrics?.source && (
                    <Badge variant="outline" className="text-[9px] tracking-widest border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-300">
                      {detail.metrics.source}
                    </Badge>
                  )}
                  <SimBadge className="!text-[9px]" />
                </div>
                {detail && (
                  <div className="mt-2 flex flex-wrap items-baseline gap-x-4 gap-y-1">
                    <span className="num text-2xl font-semibold tracking-tight">{fmt.inr(detail.metrics.ltp, 2)}</span>
                    <span className={`num flex items-center gap-1 text-sm font-medium ${detail.metrics.changePct == null ? "" : detail.metrics.changePct >= 0 ? "text-emerald-500 dark:text-emerald-400" : "text-red-500 dark:text-red-400"}`}>
                      {detail.metrics.changePct != null && (detail.metrics.changePct >= 0 ? <TrendingUp className="h-3.5 w-3.5" /> : <TrendingDown className="h-3.5 w-3.5" />)}
                      {detail.metrics.change != null ? fmt.inr(detail.metrics.change, 2) : "—"} ({fmt.pct(detail.metrics.changePct, 2)})
                    </span>
                    <span className="num text-[11px] text-muted-foreground">
                      H {fmt.inr(detail.metrics.dayHigh, 2)} · L {fmt.inr(detail.metrics.dayLow, 2)} · Vol {detail.metrics.volume != null ? detail.metrics.volume.toLocaleString("en-IN") : "—"}
                    </span>
                  </div>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <div role="group" aria-label="Chart timeframe" className="flex overflow-hidden rounded-md border">
                  {(["1d", "5m"] as const).map((tf) => (
                    <button
                      key={tf}
                      onClick={() => setConfig((c) => ({ ...c, timeframe: tf }))}
                      aria-pressed={timeframe === tf}
                      className={`px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider transition-colors ${timeframe === tf ? "bg-primary/15 text-primary" : "text-muted-foreground hover:bg-accent/50"}`}
                    >
                      {tf === "1d" ? "1D" : "5M"}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* indicators + drawing toolbar */}
            <div className="flex flex-wrap items-center gap-1.5 border-b px-3 py-2">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Indicators</span>
              {(Object.keys(INDICATOR_LABELS) as IndicatorKey[]).map((key) => (
                <button
                  key={key}
                  onClick={() => setConfig((c) => ({ ...c, indicators: { ...c.indicators, [key]: !c.indicators[key] } }))}
                  aria-pressed={flags[key]}
                  className={`rounded-md border px-2 py-0.5 text-[10px] font-medium transition-colors ${flags[key] ? "border-primary/50 bg-primary/15 text-primary" : "text-muted-foreground hover:bg-accent/50"}`}
                >{INDICATOR_LABELS[key]}</button>
              ))}
              <span className="mx-1 h-4 w-px bg-border" aria-hidden="true" />
              <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Level</span>
              <Input
                value={newLevel}
                onChange={(e) => setNewLevel(e.target.value)}
                placeholder="Price ₹"
                type="number"
                step="0.05"
                aria-label="Horizontal level price"
                className="num h-7 w-24 text-[11px]"
              />
              <Button variant="outline" size="sm" className="h-7 px-2 text-[11px]" onClick={addLevel} disabled={!symUpper || !(Number(newLevel) > 0)}>Add level</Button>
              {symLevels.length > 0 && (
                <div className="flex flex-wrap items-center gap-1">
                  {symLevels.map((l, i) => (
                    <span key={`${l.price}-${i}`} className="inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px]" style={{ borderColor: `${l.color}66` }}>
                      <span className="h-2 w-2 rounded-full" style={{ background: l.color }} />
                      <span className="num">{fmt.inr(l.price, 2)}</span>
                      <button onClick={() => removeLevel(i)} aria-label={`Remove level ${l.price}`} className="text-muted-foreground hover:text-destructive">
                        <XCircle className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="p-3">
              {!symUpper && (
                <div className="flex h-[320px] flex-col items-center justify-center gap-2 rounded-lg border border-dashed text-center text-sm text-muted-foreground">
                  <Activity className="h-6 w-6 opacity-50" />
                  Select an instrument from the watchlist, type a symbol in the order ticket, or press Ctrl K.
                  <span className="text-[11px]">Charts use stored Alpha OS bars labeled by source — never a live feed.</span>
                </div>
              )}
              {symUpper && detailLoading && (
                <div className="flex h-[320px] items-center justify-center text-sm text-muted-foreground">Loading {symUpper} bars and metrics…</div>
              )}
              {symUpper && !detailLoading && detailError && (
                <div role="alert" className="flex h-[320px] flex-col items-center justify-center gap-2 rounded-lg border border-dashed p-4 text-center text-sm text-destructive">
                  <AlertTriangle className="h-5 w-5" />
                  {detailError}
                  <span className="text-[11px] text-muted-foreground">No data is fabricated when the instrument or its bars are unavailable.</span>
                </div>
              )}
              {symUpper && !detailLoading && detail && chartBars.length === 0 && (
                <div className="flex h-[320px] items-center justify-center rounded-lg border border-dashed text-sm text-muted-foreground">
                  No {timeframe === "1d" ? "daily" : "5-minute"} bars stored for {detail.instrument.symbol}.
                </div>
              )}
              {symUpper && !detailLoading && detail && chartBars.length > 0 && (
                <PriceChart
                  bars={chartBars}
                  height={320}
                  overlays={overlays}
                  levels={chartLevels}
                  title={`${detail.instrument.symbol} · ${timeframe === "1d" ? "Daily" : "5-minute"} stored bars · source ${detail.metrics.source ?? "UNKNOWN"} · last bar ${detail.metrics.lastBarTs ? fmt.time(detail.metrics.lastBarTs) : "—"}${indicatorActive.length ? ` · ${indicatorActive.map((k) => INDICATOR_LABELS[k]).join(", ")}` : ""}`}
                />
              )}
            </div>

            {detail && (
              <div className="grid grid-cols-2 gap-2 border-t p-3 sm:grid-cols-3 xl:grid-cols-6">
                {[
                  ["Prev close", fmt.inr(detail.metrics.prevClose, 2)],
                  ["SMA 50", fmt.inr(detail.metrics.sma50, 2)],
                  ["52W high", fmt.inr(detail.metrics.high52, 2)],
                  ["52W low", fmt.inr(detail.metrics.low52, 2)],
                  ["Sector", detail.instrument.sector ?? "—"],
                  ["Last bar", detail.metrics.lastBarTs ? fmt.time(detail.metrics.lastBarTs) : "—"],
                  ["Depth", "Unavailable (no order-book source)"],
                  ["Freshness", detail.metrics.source ? `${detail.metrics.source} · stored` : "—"],
                ].map(([k, v]) => (
                  <div key={String(k)} className="min-w-0 rounded-md border bg-muted/20 px-2.5 py-1.5">
                    <div className="text-[9px] uppercase tracking-wider text-muted-foreground">{k}</div>
                    <div className="num break-words text-[11px] font-medium leading-snug" title={String(v)}>{v}</div>
                  </div>
                ))}
              </div>
            )}
          </Card>

          {/* indicator values + engine snapshot */}
          <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
            <Card className="min-w-0 p-3">
              <h2 className="mb-2 text-[12px] font-semibold">Computed indicators (from stored bars)</h2>
              {!detail && <p className="text-xs text-muted-foreground">Select an instrument to compute indicators.</p>}
              {detail && chartBars.length === 0 && <p className="text-xs text-muted-foreground">No bars for the selected timeframe.</p>}
              {detail && chartBars.length > 0 && (
                <div className="space-y-2">
                  <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                    {flags.rsi && (
                      <div className="rounded-md border bg-muted/20 px-2 py-1.5">
                        <div className="text-[9px] uppercase tracking-wider text-muted-foreground">RSI 14</div>
                        <div className={`num text-[12px] font-medium ${rsiLast == null ? "" : rsiLast >= 70 ? "text-red-500 dark:text-red-400" : rsiLast <= 30 ? "text-emerald-500 dark:text-emerald-400" : ""}`}>
                          {rsiLast != null ? rsiLast.toFixed(2) : "—"}
                        </div>
                      </div>
                    )}
                    {flags.macd && (
                      <div className="rounded-md border bg-muted/20 px-2 py-1.5">
                        <div className="text-[9px] uppercase tracking-wider text-muted-foreground">MACD hist</div>
                        <div className={`num text-[12px] font-medium ${macdHistLast == null ? "" : macdHistLast >= 0 ? "text-emerald-500 dark:text-emerald-400" : "text-red-500 dark:text-red-400"}`}>
                          {macdHistLast != null ? macdHistLast.toFixed(3) : "—"}
                        </div>
                      </div>
                    )}
                    {flags.macd && (
                      <div className="rounded-md border bg-muted/20 px-2 py-1.5">
                        <div className="text-[9px] uppercase tracking-wider text-muted-foreground">MACD / signal</div>
                        <div className="num text-[12px] font-medium">
                          {macdLineLast != null ? macdLineLast.toFixed(3) : "—"} / {macdSignalLast != null ? macdSignalLast.toFixed(3) : "—"}
                        </div>
                      </div>
                    )}
                    {flags.vwap && (
                      <div className="rounded-md border bg-muted/20 px-2 py-1.5">
                        <div className="text-[9px] uppercase tracking-wider text-muted-foreground">VWAP</div>
                        <div className="num text-[12px] font-medium">{fmt.inr(lastValue(ind.vwap), 2)}</div>
                      </div>
                    )}
                    {flags.bb && (
                      <div className="rounded-md border bg-muted/20 px-2 py-1.5">
                        <div className="text-[9px] uppercase tracking-wider text-muted-foreground">BB upper / lower</div>
                        <div className="num text-[12px] font-medium">{fmt.inr(lastValue(ind.bb.upper), 2)} / {fmt.inr(lastValue(ind.bb.lower), 2)}</div>
                      </div>
                    )}
                    {flags.sma20 && (
                      <div className="rounded-md border bg-muted/20 px-2 py-1.5">
                        <div className="text-[9px] uppercase tracking-wider text-muted-foreground">SMA 20</div>
                        <div className="num text-[12px] font-medium">{fmt.inr(lastValue(ind.sma20), 2)}</div>
                      </div>
                    )}
                    {flags.sma50 && (
                      <div className="rounded-md border bg-muted/20 px-2 py-1.5">
                        <div className="text-[9px] uppercase tracking-wider text-muted-foreground">SMA 50</div>
                        <div className="num text-[12px] font-medium">{fmt.inr(lastValue(ind.sma50), 2)}</div>
                      </div>
                    )}
                    {flags.sma200 && (
                      <div className="rounded-md border bg-muted/20 px-2 py-1.5">
                        <div className="text-[9px] uppercase tracking-wider text-muted-foreground">SMA 200</div>
                        <div className="num text-[12px] font-medium">{fmt.inr(lastValue(ind.sma200), 2)}</div>
                      </div>
                    )}
                  </div>
                  {(flags.rsi || flags.macd) && (
                    <div className="flex flex-wrap items-center gap-4">
                      {flags.rsi && rsiSeries.length > 1 && (
                        <div>
                          <div className="text-[9px] uppercase tracking-wider text-muted-foreground">RSI 14 (last {rsiSeries.length})</div>
                          <Sparkline data={rsiSeries} tone={rsiLast != null && rsiLast >= 70 ? "neg" : rsiLast != null && rsiLast <= 30 ? "pos" : "flat"} width={150} height={34} />
                        </div>
                      )}
                      {flags.macd && macdHistSeries.length > 1 && (
                        <div>
                          <div className="text-[9px] uppercase tracking-wider text-muted-foreground">MACD histogram (last {macdHistSeries.length})</div>
                          <Sparkline data={macdHistSeries} tone={(macdHistLast ?? 0) >= 0 ? "pos" : "neg"} width={150} height={34} />
                        </div>
                      )}
                    </div>
                  )}
                  {indicatorActive.length === 0 && (
                    <p className="text-xs text-muted-foreground">No indicator selected. Use the Indicators buttons above the chart.</p>
                  )}
                </div>
              )}
            </Card>

            <Card className="min-w-0 p-3">
              <h2 className="mb-2 text-[12px] font-semibold">Deterministic engine snapshot</h2>
              {!detail && <p className="text-xs text-muted-foreground">Select an instrument to load the engine snapshot.</p>}
              {detail && !detail.indicators?.ok && (
                <p className="text-xs text-muted-foreground">{detail.indicators?.error?.message ?? "Indicator snapshot unavailable."}</p>
              )}
              {detail && detail.indicators?.ok && (() => {
                const snapshot = detail.indicators.data?.snapshot;
                if (!snapshot) return <p className="text-xs text-muted-foreground">Engine returned no scalar indicator values.</p>;
                return (
                  <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                    {Object.entries(snapshot)
                      .filter(([, v]) => typeof v === "number" || typeof v === "string" || typeof v === "boolean")
                      .slice(0, 12)
                      .map(([k, v]) => (
                        <div key={k} className="rounded-md border bg-muted/20 px-2 py-1.5">
                          <div className="truncate text-[9px] uppercase tracking-wider text-muted-foreground">{k.replace(/_/g, " ")}</div>
                          <div className="num truncate text-[12px]">{typeof v === "number" ? fmt.num(v, 2) : String(v)}</div>
                        </div>
                      ))}
                  </div>
                );
              })()}
            </Card>
          </div>
        </div>

        {!config.collapsed.right && <Divider label="Resize order ticket panel" onPointerDown={startDrag("right")} onPointerMove={onDragMove} onPointerUp={endDrag} />}

        {/* ── order ticket ── */}
        {!config.collapsed.right && (
          <div className="min-w-0 space-y-3">
            <Card className="min-w-0 p-3">
              <div className="mb-3 flex items-center justify-between gap-2">
                <h2 className="text-[12px] font-semibold">Order ticket</h2>
                <SimBadge className="!text-[9px]" />
              </div>

              <label className="mb-1 block text-[10px] uppercase tracking-wider text-muted-foreground" htmlFor="terminal-symbol">Instrument</label>
              <Input
                id="terminal-symbol"
                value={symbol}
                onChange={(e) => { setSymbol(e.target.value.toUpperCase()); setResult(null); setConfirming(false); }}
                placeholder="SYMBOL"
                className="num h-9 w-full font-mono"
                autoComplete="off"
                spellCheck={false}
              />
              {detail && (
                <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10px] text-muted-foreground">
                  <span>{detail.instrument.name}</span>
                  <span>{detail.instrument.exchange} · {detail.instrument.segment}</span>
                  {detail.instrument.lotSize ? <span className="num">Lot {detail.instrument.lotSize}</span> : null}
                </div>
              )}

              <div className="mt-3 grid grid-cols-2 gap-1.5" role="group" aria-label="Order side">
                {(["BUY", "SELL"] as const).map((s) => (
                  <button
                    key={s}
                    onClick={() => { setSide(s); setConfirming(false); }}
                    aria-pressed={side === s}
                    className={`rounded-md border px-2 py-1.5 text-[11px] font-bold tracking-wider transition-colors ${
                      side === s
                        ? s === "BUY"
                          ? "border-emerald-500/60 bg-emerald-500/15 text-emerald-600 dark:text-emerald-300"
                          : "border-red-500/60 bg-red-500/15 text-red-600 dark:text-red-400"
                        : "text-muted-foreground hover:bg-accent/50"
                    }`}
                  >{s}</button>
                ))}
              </div>

              <div className="mt-3 grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-[10px] uppercase tracking-wider text-muted-foreground" htmlFor="terminal-qty">Quantity</label>
                  <Input id="terminal-qty" value={qty} onChange={(e) => { setQty(e.target.value); setConfirming(false); }} type="number" min={1} step={1} className="num h-8 text-xs" />
                </div>
                <div>
                  <label className="mb-1 block text-[10px] uppercase tracking-wider text-muted-foreground" htmlFor="terminal-type">Order type</label>
                  <select
                    id="terminal-type"
                    value={orderType}
                    onChange={(e) => { setOrderType(e.target.value as "MARKET" | "LIMIT"); setConfirming(false); }}
                    className="h-8 w-full rounded-md border bg-background px-2 text-xs"
                  >
                    <option value="MARKET">MARKET</option>
                    <option value="LIMIT">LIMIT</option>
                  </select>
                </div>
              </div>

              {orderType === "LIMIT" && (
                <div className="mt-2">
                  <label className="mb-1 block text-[10px] uppercase tracking-wider text-muted-foreground" htmlFor="terminal-limit">Limit price (₹)</label>
                  <Input id="terminal-limit" value={limitPrice} onChange={(e) => setLimitPrice(e.target.value)} type="number" step="0.05" placeholder="Limit ₹" className="num h-8 text-xs" />
                </div>
              )}

              <div className="mt-2 grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-[10px] uppercase tracking-wider text-muted-foreground" htmlFor="terminal-sl">Stop-loss (₹, opt)</label>
                  <Input id="terminal-sl" value={stopLoss} onChange={(e) => setStopLoss(e.target.value)} type="number" step="0.05" placeholder="Stop ₹" className="num h-8 text-xs" />
                </div>
                <div>
                  <label className="mb-1 block text-[10px] uppercase tracking-wider text-muted-foreground" htmlFor="terminal-tgt">Target (₹, opt)</label>
                  <Input id="terminal-tgt" value={target} onChange={(e) => setTarget(e.target.value)} type="number" step="0.05" placeholder="Target ₹" className="num h-8 text-xs" />
                </div>
              </div>

              <div className="mt-2 grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-[10px] uppercase tracking-wider text-muted-foreground" htmlFor="terminal-product">Product</label>
                  <select
                    id="terminal-product"
                    value={product}
                    onChange={(e) => setProduct(e.target.value as "INTRADAY" | "DELIVERY")}
                    className="h-8 w-full rounded-md border bg-background px-2 text-xs"
                  >
                    <option value="INTRADAY">INTRADAY</option>
                    <option value="DELIVERY">DELIVERY</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[10px] uppercase tracking-wider text-muted-foreground" htmlFor="terminal-validity">Validity</label>
                  <select
                    id="terminal-validity"
                    value={validity}
                    onChange={(e) => setValidity(e.target.value as "DAY" | "GTC")}
                    className="h-8 w-full rounded-md border bg-background px-2 text-xs"
                  >
                    <option value="DAY">DAY</option>
                    <option value="GTC">GTC</option>
                  </select>
                </div>
              </div>

              {/* capital impact */}
              <div className="mt-3 space-y-1.5 rounded-lg border bg-muted/20 p-2.5 text-[11px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Order value</span>
                  <span className="num font-medium">{notional != null ? fmt.inr(notional, 2) : "—"}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Available paper cash</span>
                  <span className="num font-medium">{availableCash != null ? fmt.inr(availableCash, 2) : "—"}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Capital impact</span>
                  {cashOk == null ? <span className="text-muted-foreground">—</span> : cashOk
                    ? <span className="flex items-center gap-1 text-emerald-600 dark:text-emerald-400"><CheckCircle2 className="h-3 w-3" /> Within available cash</span>
                    : <span className="flex items-center gap-1 text-red-600 dark:text-red-400"><XCircle className="h-3 w-3" /> Exceeds available cash</span>}
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Est. charges (statutory, SIMULATED)</span>
                  <span className="num font-medium">
                    {estimateLoading ? "…" : estimate?.charges ? fmt.inr(estimate.charges.total, 2) : estimateError ? "unavailable" : "—"}
                  </span>
                </div>
                {estimate?.charges?.total != null && (
                  <div className="border-t pt-1.5 text-[10px] leading-relaxed text-muted-foreground">
                    Brokerage {fmt.inr(estimate.charges.brokerage, 2)} · STT {fmt.inr(estimate.charges.stt, 2)} · Txn {fmt.inr(estimate.charges.exchange_txn, 2)} · GST {fmt.inr(estimate.charges.gst, 2)} · Stamp {fmt.inr(estimate.charges.stamp_duty, 2)}
                    <div className="mt-0.5">Schedule effective {estimate.charges.schedule?.effective_from ?? "—"} · {estimate.note}</div>
                  </div>
                )}
                {estimateError && <div className="text-[10px] text-muted-foreground">Charge estimate unavailable: {estimateError}</div>}
              </div>

              {/* pre-trade risk check */}
              <div className="mt-3 space-y-1.5 rounded-lg border bg-muted/20 p-2.5 text-[11px]" aria-label="Pre-trade risk check">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Pre-trade risk check</div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Kill switch</span>
                  {kill
                    ? <span className="flex items-center gap-1 text-red-600 dark:text-red-400"><ShieldAlert className="h-3 w-3" /> ENGAGED — orders blocked</span>
                    : <span className="flex items-center gap-1 text-emerald-600 dark:text-emerald-400"><ShieldCheck className="h-3 w-3" /> Clear</span>}
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Risk engine trading</span>
                  <span className={tradingEnabled ? "text-emerald-600 dark:text-emerald-400" : "text-amber-600 dark:text-amber-400"}>{riskCfg ? (tradingEnabled ? "enabled (paper)" : "disabled") : "—"}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Risk budget / trade</span>
                  <span className="num font-medium">{riskBudget != null ? fmt.inr(riskBudget, 0) : "—"}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Suggested qty (risk-based)</span>
                  <span className="num font-medium">{suggestedQty != null ? suggestedQty : "—"}</span>
                </div>
                {(riskCfg?.maxOpenPositions != null || portfolio?.positions?.length != null) && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted-foreground">Open positions</span>
                    <span className="num font-medium">{portfolio?.positions?.length ?? 0} / {riskCfg?.maxOpenPositions ?? "—"}</span>
                  </div>
                )}
                <div className="text-[10px] text-muted-foreground">
                  The backend risk engine re-validates every order (capital, exposure, daily loss, duplicate, session, price freshness). This panel is an indicator only.
                </div>
              </div>

              {!confirming && (
                <Button
                  onClick={requestConfirm}
                  disabled={busy || !symUpper || !(qtyNum > 0) || !Number.isInteger(qtyNum)}
                  className="mt-3 w-full"
                  variant={side === "SELL" ? "destructive" : "default"}
                >
                  Place order (SIMULATED)
                </Button>
              )}

              {confirming && (
                <div className="mt-3 space-y-2 rounded-lg border border-primary/40 bg-primary/5 p-2.5 text-[11px]">
                  <div className="font-semibold">Confirm order — SIMULATED paper only</div>
                  <div className="leading-relaxed text-muted-foreground">
                    <span className="num font-medium text-foreground">{side} {qtyNum} × {symUpper}</span> · {orderType}{orderType === "LIMIT" ? ` @ ₹${limitPrice || "—"}` : ""} · {product} · {validity}
                    {notional != null ? ` · value ${fmt.inr(notional, 2)}` : ""}
                    {estimate?.charges?.total != null ? ` · est. charges ${fmt.inr(estimate.charges.total, 2)}` : ""}
                  </div>
                  <div className="flex items-center gap-2">
                    <Button onClick={submit} disabled={busy} className="h-8 flex-1 text-xs">{busy ? "Submitting…" : "Confirm SIMULATED order"}</Button>
                    <Button onClick={() => setConfirming(false)} disabled={busy} variant="outline" className="h-8 text-xs">Cancel</Button>
                  </div>
                  <div className="text-[10px] text-muted-foreground">No real broker order is sent. Live trading is disabled in code.</div>
                </div>
              )}

              {result && (
                <div
                  role={result.kind === "err" ? "alert" : "status"}
                  className={`mt-3 rounded-lg border p-2.5 text-[11px] leading-relaxed ${result.kind === "err" ? "border-red-500/40 bg-red-500/10 text-red-600 dark:text-red-300" : "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"}`}
                >
                  <div className="font-semibold">{result.title}</div>
                  <div>{result.detail}</div>
                </div>
              )}

              <p className="mt-2 text-[10px] leading-relaxed text-muted-foreground">
                SIMULATED EXECUTION — paper fills come from a local model, not a broker. No real order is sent. Live trading is disabled in code.
              </p>
            </Card>
          </div>
        )}
      </div>

      {/* ── unified blotter ── */}
      <Card className="min-w-0 p-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-[12px] font-semibold">Blotter</h2>
            <div role="group" aria-label="Blotter tabs" className="flex overflow-hidden rounded-md border">
              {([
                ["orders", `Orders (${orders.length})`],
                ["positions", `Positions (${(portfolio?.positions ?? []).length})`],
                ["trades", `Trades (${trades.length})`],
              ] as const).map(([key, label]) => (
                <button
                  key={key}
                  onClick={() => setBlotterTab(key)}
                  aria-pressed={blotterTab === key}
                  className={`px-2.5 py-1 text-[11px] font-medium transition-colors ${blotterTab === key ? "bg-primary/15 text-primary" : "text-muted-foreground hover:bg-accent/50"}`}
                >{label}</button>
              ))}
            </div>
            <Input
              value={blotterFilter}
              onChange={(e) => setBlotterFilter(e.target.value)}
              placeholder="Filter symbol…"
              aria-label="Filter blotter"
              className="h-7 w-32 text-[11px]"
            />
            {blotterTab === "orders" && (
              <select
                aria-label="Filter orders by status"
                value={blotterStatus}
                onChange={(e) => setBlotterStatus(e.target.value)}
                className="h-7 rounded-md border bg-background px-1.5 text-[11px]"
              >
                <option value="ALL">All statuses</option>
                <option value="OPEN">Open</option>
                <option value="FILLED">Filled</option>
                <option value="REJECTED">Rejected</option>
                <option value="CANCELLED">Cancelled</option>
              </select>
            )}
          </div>
          <Button variant="outline" size="sm" className="h-7 gap-1.5 text-[11px]" onClick={exportBlotter}>
            <Download className="h-3 w-3" /> Export CSV
          </Button>
        </div>

        <div className="max-h-[300px] overflow-auto">
          {blotterTab === "orders" && (
            filteredOrders.length === 0 ? (
              <p className="py-4 text-center text-xs text-muted-foreground">No paper orders match this filter.</p>
            ) : (
              <table className="w-full text-left text-[11px]">
                <thead className="sticky top-0 bg-card text-[9px] uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th className="py-1.5 pr-2">Symbol</th><th className="py-1.5 pr-2">Side</th><th className="py-1.5 pr-2">Type</th>
                    <th className="py-1.5 pr-2 text-right">Qty</th><th className="py-1.5 pr-2 text-right">Filled</th>
                    <th className="py-1.5 pr-2 text-right">Fill ₹</th><th className="py-1.5 pr-2">Status</th><th className="py-1.5">Placed</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredOrders.map((o) => (
                    <tr key={o.id} className="border-t">
                      <td className="num py-1.5 pr-2 font-medium">{o.symbol}</td>
                      <td className="py-1.5 pr-2"><SidePill side={o.side} /></td>
                      <td className="py-1.5 pr-2">{o.orderType}</td>
                      <td className="num py-1.5 pr-2 text-right">{o.qty}</td>
                      <td className="num py-1.5 pr-2 text-right">{o.filledQty}</td>
                      <td className="num py-1.5 pr-2 text-right">{o.fillPrice != null ? fmt.inr(o.fillPrice, 2) : "—"}</td>
                      <td className="py-1.5 pr-2"><Badge variant="outline" className="text-[8px] tracking-widest">{o.status.replace(/_/g, " ")}</Badge></td>
                      <td className="num py-1.5 text-[10px] text-muted-foreground">{fmt.time(o.placedAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )
          )}
          {blotterTab === "positions" && (
            filteredPositions.length === 0 ? (
              <p className="py-4 text-center text-xs text-muted-foreground">No open positions in the active paper account.</p>
            ) : (
              <table className="w-full text-left text-[11px]">
                <thead className="sticky top-0 bg-card text-[9px] uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th className="py-1.5 pr-2">Symbol</th><th className="py-1.5 pr-2 text-right">Qty</th>
                    <th className="py-1.5 pr-2 text-right">Avg</th><th className="py-1.5 pr-2 text-right">LTP</th>
                    <th className="py-1.5 pr-2 text-right">Market value</th><th className="py-1.5 text-right">Unrealized P&amp;L</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredPositions.map((p) => (
                    <tr key={p.symbol} className="border-t">
                      <td className="num py-1.5 pr-2 font-medium">{p.symbol}</td>
                      <td className="num py-1.5 pr-2 text-right">{p.qty}</td>
                      <td className="num py-1.5 pr-2 text-right">{fmt.inr(p.avgPrice, 2)}</td>
                      <td className="num py-1.5 pr-2 text-right">{fmt.inr(p.last, 2)}</td>
                      <td className="num py-1.5 pr-2 text-right">{fmt.inr(p.marketValue, 2)}</td>
                      <td className={`num py-1.5 text-right ${pnlCls(p.unrealizedPnl)}`}>{fmt.inr(p.unrealizedPnl, 2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )
          )}
          {blotterTab === "trades" && (
            filteredTrades.length === 0 ? (
              <p className="py-4 text-center text-xs text-muted-foreground">No closed paper trades yet.</p>
            ) : (
              <table className="w-full text-left text-[11px]">
                <thead className="sticky top-0 bg-card text-[9px] uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th className="py-1.5 pr-2">Symbol</th><th className="py-1.5 pr-2">Side</th><th className="py-1.5 pr-2 text-right">Qty</th>
                    <th className="py-1.5 pr-2 text-right">Entry</th><th className="py-1.5 pr-2 text-right">Exit</th>
                    <th className="py-1.5 pr-2 text-right">Charges</th><th className="py-1.5 pr-2 text-right">Net P&amp;L</th>
                    <th className="py-1.5 pr-2">Exit reason</th><th className="py-1.5">Exit at</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredTrades.map((t) => (
                    <tr key={t.id} className="border-t">
                      <td className="num py-1.5 pr-2 font-medium">{t.symbol}</td>
                      <td className="py-1.5 pr-2"><SidePill side={t.side} /></td>
                      <td className="num py-1.5 pr-2 text-right">{t.qty}</td>
                      <td className="num py-1.5 pr-2 text-right">{fmt.inr(t.entryPrice, 2)}</td>
                      <td className="num py-1.5 pr-2 text-right">{fmt.inr(t.exitPrice, 2)}</td>
                      <td className="num py-1.5 pr-2 text-right">{fmt.inr(t.charges, 2)}</td>
                      <td className={`num py-1.5 pr-2 text-right ${pnlCls(t.pnl)}`}>{fmt.inr(t.pnl, 2)}</td>
                      <td className="py-1.5 pr-2 text-[10px]">{t.exitReason}</td>
                      <td className="num py-1.5 text-[10px] text-muted-foreground">{fmt.time(t.exitAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )
          )}
        </div>
        <p className="mt-2 text-[10px] text-muted-foreground">
          SIMULATED paper records. CSV export uses the current filter. Live execution is disabled in code.
        </p>
      </Card>
    </div>
  );
}
