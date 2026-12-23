"use client";

/**
 * MARKET LAB DASHBOARD — integrated inside Alpha OS.
 *
 * Design reference and adapted layout/CSS: Market Lab
 * (https://github.com/heysanjeevv/market-lab, MIT License,
 *  Copyright (c) 2026 Market Lab contributors).
 *
 * All data comes from Alpha OS endpoints:
 *   /api/market-lab/overview   (Instrument master + stored PriceBar + sectors)
 *   /api/market-lab/symbol     (daily + 5m bars, engine indicator snapshot via MCP tool)
 *   /api/strategies, /api/paper/portfolio, /api/risk, /api/fno?symbol=...
 * Existing Alpha OS rooms open through onOpenRoom (Office shell) or "/" links.
 * Prices are labelled MOCK when the stored source is MOCK. No fake data.
 */
import * as React from "react";
import { api } from "@/components/alpha/shared";
import { PriceChart, type Bar } from "@/components/alpha/price-chart";
import s from "./market-lab.module.css";
import {
  RefreshCw, X, Search, Sun, Moon, FlaskConical, ScanSearch, Gavel, Layers,
  ShieldCheck, Wallet, Database, LineChart as LineIcon, Activity, ChevronLeft,
} from "lucide-react";

type RangeKey = "today" | "w1" | "m1";
const RANGES: { key: RangeKey; label: string }[] = [
  { key: "today", label: "Today" },
  { key: "w1", label: "Week" },
  { key: "m1", label: "1 month" },
];

function n2(v: number | null | undefined, digits = 2): string {
  if (v == null || !isFinite(v)) return "—";
  return v.toLocaleString("en-IN", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}
function pctStr(v: number | null | undefined): string {
  if (v == null || !isFinite(v)) return "—";
  return `${v > 0 ? "+" : ""}${v.toFixed(2)}%`;
}
function tone(v: number | null | undefined): string {
  if (v == null || !isFinite(v) || v === 0) return s.flat;
  return v > 0 ? s.up : s.down;
}
function istTs(ts: string | null | undefined, withTime = false): string {
  if (!ts) return "—";
  try {
    return new Date(ts).toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata", day: "2-digit", month: "short",
      ...(withTime ? { hour: "2-digit", minute: "2-digit", hour12: false } : {}),
    });
  } catch { return "—"; }
}

function Sparkline({ data, color, height = 34 }: { data: number[]; color?: string; height?: number }) {
  if (!data || data.length < 2) return null;
  const min = Math.min(...data), max = Math.max(...data);
  const span = max - min || 1;
  const pts = data.map((v, i) => `${(i / (data.length - 1)) * 100},${28 - ((v - min) / span) * 24}`).join(" ");
  const rise = data[data.length - 1] >= data[0];
  return (
    <svg viewBox="0 0 100 30" preserveAspectRatio="none" style={{ width: "100%", height, display: "block" }} aria-hidden="true">
      <polyline
        points={pts} fill="none" strokeWidth="1.6"
        stroke={color ?? (rise ? "var(--ml-up)" : "var(--ml-down)")}
        vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round"
      />
    </svg>
  );
}

export function MarketLab({
  onOpenRoom,
  standalone = false,
  initialSymbol,
}: {
  onOpenRoom?: (view: string) => void;
  standalone?: boolean;
  initialSymbol?: string;
}) {
  const [ov, setOv] = React.useState<any>(null);
  const [err, setErr] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [tick, setTick] = React.useState(0);
  const [dark, setDark] = React.useState(true);
  const [istNow, setIstNow] = React.useState("--:--:--");
  const [range, setRange] = React.useState<RangeKey>("today");
  const [sector, setSector] = React.useState<string | null>(null);
  const [query, setQuery] = React.useState("");

  const [symbol, setSymbol] = React.useState<string | null>(null);
  const [modal, setModal] = React.useState<any>(null);
  const [modalErr, setModalErr] = React.useState<string | null>(null);
  const [modalLoading, setModalLoading] = React.useState(false);
  const [tf, setTf] = React.useState<"1d" | "5m">("1d");
  const [fno, setFno] = React.useState<{ loading?: boolean; data?: any; error?: string } | null>(null);

  const [strategyLib, setStrategyLib] = React.useState<any>(null);
  const [paper, setPaper] = React.useState<any>(null);
  const [risk, setRisk] = React.useState<any>(null);

  /* theme + clock */
  React.useEffect(() => {
    queueMicrotask(() => setDark(document.documentElement.classList.contains("dark")));
    const t = setInterval(() => {
      setIstNow(new Date().toLocaleTimeString("en-GB", { timeZone: "Asia/Kolkata", hour12: false }));
    }, 1000);
    queueMicrotask(() => setIstNow(new Date().toLocaleTimeString("en-GB", { timeZone: "Asia/Kolkata", hour12: false })));
    return () => clearInterval(t);
  }, []);
  const toggleTheme = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
    try { localStorage.setItem("alpha-theme", next ? "dark" : "light"); } catch {}
  };

  /* overview data */
  const loadOv = React.useCallback(async () => {
    try {
      const d = await api("/api/market-lab/overview");
      setOv(d);
      setErr(null);
    } catch (e: any) {
      setErr(String(e?.message ?? e));
    } finally {
      setLoading(false);
    }
  }, []);
  React.useEffect(() => {
    queueMicrotask(() => { void loadOv(); });
    const t = setInterval(loadOv, 60_000);
    return () => clearInterval(t);
  }, [loadOv, tick]);

  /* existing Alpha OS endpoints (strategy library, paper portfolio, risk) */
  React.useEffect(() => {
    let alive = true;
    (async () => {
      const [st, pf, rk] = await Promise.all([
        api("/api/strategies").catch(() => null),
        api("/api/paper/portfolio").catch(() => null),
        api("/api/risk").catch(() => null),
      ]);
      if (!alive) return;
      setStrategyLib(st); setPaper(pf); setRisk(rk);
    })();
    return () => { alive = false; };
  }, []);

  /* symbol modal */
  const openSymbol = React.useCallback(async (sym: string) => {
    setSymbol(sym);
    setTf("1d");
    setModal(null);
    setModalErr(null);
    setFno(null);
    setModalLoading(true);
    try {
      const d = await api(`/api/market-lab/symbol?symbol=${encodeURIComponent(sym)}`);
      setModal(d);
    } catch (e: any) {
      setModalErr(String(e?.message ?? e));
    } finally {
      setModalLoading(false);
    }
  }, []);

  React.useEffect(() => {
    if (!initialSymbol) return;
    let active = true;
    queueMicrotask(() => {
      if (active) void openSymbol(initialSymbol);
    });
    return () => { active = false; };
  }, [initialSymbol, openSymbol]);

  React.useEffect(() => {
    if (!symbol) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setSymbol(null); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [symbol]);

  const loadFno = async (sym: string) => {
    setFno({ loading: true });
    try {
      const d = await api(`/api/fno?symbol=${encodeURIComponent(sym)}`);
      setFno({ data: d });
    } catch (e: any) {
      setFno({ error: String(e?.message ?? e) });
    }
  };

  const go = (view: string) => {
    if (onOpenRoom) onOpenRoom(view);
    else window.location.href = "/";
  };

  const rangeVal = (x: any): number | null =>
    range === "today" ? x.changePct : range === "w1" ? x.w1 : x.m1;
  const sectorVal = (x: any): number | null =>
    range === "today" ? x.avgPct : range === "w1" ? x.avgW1 : x.avgM1;
  const rangeLabel = RANGES.find((r) => r.key === range)?.label ?? "Today";

  const eq: any[] = ov ? ov.stocks.filter((x: any) => x.available && x.segment === "EQ") : [];
  const ranked = eq.slice().sort((a, b) => (rangeVal(b) ?? -1e9) - (rangeVal(a) ?? -1e9));
  const leaders = ranked.filter((x) => rangeVal(x) != null).slice(0, 8);
  const laggards = ranked.slice().reverse().filter((x) => rangeVal(x) != null).slice(0, 8);
  const filtered = ranked.filter((x) =>
    (!sector || x.sector === sector) &&
    (!query.trim() || x.symbol.includes(query.trim().toUpperCase()) || String(x.name).toUpperCase().includes(query.trim().toUpperCase()))
  );
  const sectors: any[] = ov ? ov.sectors : [];
  const topSector = sectors[0] ?? null;
  const weakSector = sectors.length ? sectors[sectors.length - 1] : null;
  const nifty = ov?.indices?.find((i: any) => i.symbol === "NIFTY50") ?? null;
  const selectedMembers = sector ? ranked.filter((x) => x.sector === sector) : [];

  const modalBars: Bar[] = React.useMemo(() => {
    if (!modal) return [];
    const src = tf === "1d" ? modal.dailyBars : modal.intradayBars;
    return (src ?? []).map((b: any) => ({ ts: b.ts, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v }));
  }, [modal, tf]);

  // The MCP get_indicators tool returns { symbol, timeframe, barsUsed, snapshot }.
  const snap: any = modal?.indicators?.ok ? (modal.indicators.data?.snapshot ?? modal.indicators.data) : null;

  return (
    <div className={s.mlRoot} data-market-lab="true">
      {/* Google fonts used by Market Lab; falls back to system fonts when offline. */}
      <link
        rel="stylesheet"
        href="https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@500;600;700&family=Inter:wght@400;500;600;700;800&family=JetBrains+Mono:wght@400;500;600;700&display=swap"
      />

      {/* ── data source bar (Market Lab #src) ── */}
      <div className={s.sourceBar}>
        <span className={s.sourceLabel}>Data source</span>
        <span className={`${s.sourceChip} ${s.sourceChipOn}`}>
          <span className={ov?.session?.status === "OPEN" ? s.dotOn : s.dotOff} />
          Alpha OS market data
        </span>
        <span className={s.sourceChip}>{ov ? `${ov.meta.dataLabel} · labelled` : "loading…"}</span>
        <span className={s.sourceMeta}>
          {ov?.meta?.latestBarTs ? <span>Last bar: {istTs(ov.meta.latestBarTs)}</span> : null}
          <button className={s.hbtn} onClick={() => go("mdat-overview")}>
            <Database size={13} /> Data Centre
          </button>
        </span>
      </div>

      {/* ── disclaimer strip (Market Lab #disc, adapted) ── */}
      <div className={s.disc}>
        <b>Research dashboard inside Alpha OS · not investment advice.</b>{" "}
        Market Lab layout adapted from the open-source Market Lab project (MIT). Prices are the last stored Alpha OS bars
        (source label shown above) — not a live tick feed. You are responsible for your own trades.
      </div>

      {/* ── header ── */}
      <div className={s.header}>
        {standalone && (
          <a className={s.hbtn} href="/" style={{ textDecoration: "none" }}>
            <ChevronLeft size={14} /> Alpha OS
          </a>
        )}
        <div>
          <h1 className={s.title}>Market Lab</h1>
          <div className={s.sub}>
            NSE / BSE market dashboard · {ov ? `${ov.meta.instrumentCount} instruments · ${ov.meta.barCount.toLocaleString("en-IN")} stored daily bars` : "connecting…"}
          </div>
        </div>
        <span className={s.spacer} />
        {ov && (
          <span className={s.sessionBadge}>
            <span className={ov.session.status === "OPEN" ? s.dotOn : s.dotOff} />
            {ov.session.label}
          </span>
        )}
        <span className={s.clock}>{istNow} IST</span>
        <button className={s.hbtn} onClick={toggleTheme} aria-label="Toggle theme">
          {dark ? <Sun size={14} /> : <Moon size={14} />} {dark ? "Light mode" : "Dark mode"}
        </button>
        <button className={s.hbtn} onClick={() => setTick((t) => t + 1)}>
          <RefreshCw size={14} /> Refresh
        </button>
        <button className={`${s.hbtn} ${s.hbtnOn}`} onClick={() => go("lab")}>
          <FlaskConical size={14} /> Strategy Lab
        </button>
      </div>

      {err && (
        <div className={s.errorBox}>
          <b>DATA UNAVAILABLE:</b> {err}. The dashboard shows nothing instead of inventing prices. Check the Alpha OS data store and retry.
        </div>
      )}
      {!ov && loading && !err && <div className={s.boot}>Loading Market Lab data from Alpha OS…</div>}

      {ov && (
        <div className={s.body}>
          {/* ── market overview (indices) ── */}
          <div className={s.section}>
            <div className={s.sectionHead}>
              <h2 className={s.h2}>Market Overview</h2>
              <span className={s.hint}>Last stored daily bars · click a card or the Sector Map below</span>
            </div>
            <div className={s.indexRow}>
              {ov.indices.map((ix: any) => (
                <button key={ix.symbol} className={s.indexCard} style={{ textAlign: "left", cursor: "pointer" }}
                  onClick={() => (ix.available ? openSymbol(ix.symbol) : undefined)}>
                  <div className={s.indexTop}>
                    <span className={s.indexName}>{ix.name}</span>
                    <span className={s.tagMock}>{ix.source ?? "no bars"}</span>
                  </div>
                  <div className={s.indexVal}>{ix.available ? n2(ix.ltp) : "DATA UNAVAILABLE"}</div>
                  <div className={`${s.indexChg} ${tone(ix.changePct)}`}>
                    {ix.available ? `${pctStr(ix.changePct)} · ${ix.change >= 0 ? "+" : ""}${n2(ix.change)}` : "—"}
                  </div>
                  <div className={`${s.indexSpark}`}><Sparkline data={ix.sparkline} /></div>
                </button>
              ))}
              <div className={s.indexCard}>
                <div className={s.indexTop}><span className={s.indexName}>Market breadth</span><span className={s.tagMock}>EQ</span></div>
                <div className={s.indexVal}>{ov.breadth.advances} <span className={s.up}>▲</span> / {ov.breadth.declines} <span className={s.down}>▼</span></div>
                <div className={s.muted} style={{ fontSize: 11.5 }}>
                  {ov.breadth.advPct}% advancing of {ov.breadth.total} stocks · {ov.breadth.unchanged} unchanged
                </div>
                <div className={s.breadthBar}>
                  <div className={s.breadthAdv} style={{ width: `${ov.breadth.advPct}%` }} />
                  <div className={s.breadthDec} style={{ width: `${100 - ov.breadth.advPct}%` }} />
                </div>
              </div>
            </div>
          </div>

          {/* ── main grid: Smart Money + sidebar ── */}
          <div className={s.mainGrid}>
            <div className={s.col}>
              <div className={s.section}>
                <div className={s.sectionHead}>
                  <h2 className={s.h2}>Smart Money</h2>
                  <span className={s.hint}>
                    Stocks ranked by {rangeLabel.toLowerCase()} move (stored bars) · click a tile to open the chart
                  </span>
                </div>

                {/* sector chips */}
                <div className={s.chips}>
                  <button className={`${s.chip} ${!sector ? s.chipOn : ""}`} onClick={() => setSector(null)}>
                    All <span className={s.chipPct}>{eq.length}</span>
                  </button>
                  {sectors.map((sec: any) => (
                    <button key={sec.name}
                      className={`${s.chip} ${sector === sec.name ? s.chipOn : ""}`}
                      onClick={() => setSector(sector === sec.name ? null : sec.name)}>
                      {sec.name}
                      <span className={`${s.chipPct} ${sector === sec.name ? "" : tone(sectorVal(sec))}`}>{pctStr(sectorVal(sec))}</span>
                    </button>
                  ))}
                </div>

                {/* leaders / laggards */}
                <div className={s.lists}>
                  {[{ title: "Leaders ▲", rows: leaders }, { title: "Laggards ▼", rows: laggards }].map((grp) => (
                    <div key={grp.title} className={s.list}>
                      <div className={s.listHead}>
                        <span className={grp.title.includes("▲") ? s.up : s.down}>{grp.title}</span>
                        <span className={s.muted}>{rangeLabel}</span>
                      </div>
                      {grp.rows.map((x, i) => (
                        <button key={x.symbol} className={s.rankRow} onClick={() => openSymbol(x.symbol)}>
                          <span className={s.rankNo}>{String(i + 1).padStart(2, "0")}</span>
                          <span className={s.rankSym}>{x.symbol}</span>
                          <span className={s.rankPrice}>{n2(x.ltp)}</span>
                          <span className={`${s.rankPct} ${tone(rangeVal(x))}`}>{pctStr(rangeVal(x))}</span>
                        </button>
                      ))}
                    </div>
                  ))}
                </div>

                {/* tiles */}
                <div className={s.tilesHead}>
                  <span className={s.hint} style={{ fontWeight: 700 }}>
                    Stock tiles · {filtered.length}{sector ? ` in ${sector}` : ""}
                  </span>
                  <span className={s.spacer} />
                  <div style={{ position: "relative", display: "flex", alignItems: "center", minWidth: 190, flex: 1, maxWidth: 300 }}>
                    <Search size={13} style={{ position: "absolute", left: 9, color: "var(--ml-muted)" }} />
                    <input
                      className={s.search}
                      style={{ paddingLeft: 26, width: "100%" }}
                      placeholder="Search symbol or name"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      aria-label="Search stocks"
                    />
                  </div>
                </div>
                <div className={s.tiles}>
                  {filtered.map((x, i) => (
                    <button key={x.symbol} className={s.tile} onClick={() => openSymbol(x.symbol)}>
                      <div className={s.tileTop}>
                        <span className={s.tileRank}>{String(i + 1).padStart(2, "0")}</span>
                        <span className={s.tileSym}>{x.symbol}</span>
                        <span className={s.tagMock}>{x.source}</span>
                      </div>
                      <div className={`${s.tilePrice} ${tone(rangeVal(x))}`}>{n2(x.ltp)}</div>
                      <div className={`${s.tilePct} ${tone(rangeVal(x))}`}>
                        {pctStr(rangeVal(x))} <span className={s.muted} style={{ fontWeight: 400 }}>{range === "today" ? "today" : rangeLabel.toLowerCase()}</span>
                      </div>
                      <div className={s.tileSpark}><Sparkline data={x.sparkline} /></div>
                      <div className={s.tileSector}>
                        {x.sector}{x.hasFno ? " · F&O" : ""}{x.above50 === false ? " · <50DMA" : ""}
                      </div>
                    </button>
                  ))}
                  {!filtered.length && (
                    <div className={s.notice} style={{ gridColumn: "1 / -1" }}>
                      No stored stocks match this filter in the Alpha OS universe.
                    </div>
                  )}
                </div>
              </div>

              {/* ── Sector Map ── */}
              <div className={s.section}>
                <div className={s.sectionHead}>
                  <h2 className={s.h2}>Sector Map</h2>
                  <span className={s.hint}>Bubble = sector, size = number of stocks in the Alpha OS universe; colour = equal-weight move</span>
                  <span className={s.spacer} />
                  <div className={s.rangeTabs} role="tablist" aria-label="Sector return range">
                    {RANGES.map((r) => (
                      <button key={r.key} role="tab" aria-selected={range === r.key}
                        className={`${s.rangeTab} ${range === r.key ? s.rangeTabOn : ""}`}
                        onClick={() => setRange(r.key)}>
                        {r.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className={s.bubbles}>
                  {sectors.map((sec: any) => {
                    const v = sectorVal(sec);
                    const r = Math.round(52 + Math.min(34, sec.count * 6));
                    const cls = v == null ? s.bubbleFlat : v > 0 ? s.bubbleUp : v < 0 ? s.bubbleDown : s.bubbleFlat;
                    return (
                      <button key={sec.name}
                        className={`${s.bubble} ${cls} ${sector === sec.name ? s.bubbleOn : ""}`}
                        style={{ width: r, height: r }}
                        title={`${sec.name}: ${pctStr(v)} · ${sec.advancers} up / ${sec.decliners} down · ${sec.count} stocks`}
                        onClick={() => setSector(sector === sec.name ? null : sec.name)}>
                        <span className={s.bubbleName}>{sec.name}</span>
                        <span className={`${s.bubblePct} ${tone(v)}`}>{pctStr(v)}</span>
                        <span className={s.bubbleSub}>{sec.count} stocks</span>
                      </button>
                    );
                  })}
                </div>

                <div className={s.tableWrap}>
                  <table className={s.table}>
                    <thead>
                      <tr>
                        <th>Sector</th><th>Stocks</th><th>Today</th><th>Week</th><th>1 month</th>
                        <th>Up / Down</th><th>Top stock</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sectors.map((sec: any) => (
                        <tr key={sec.name} onClick={() => setSector(sector === sec.name ? null : sec.name)}>
                          <td className={s.symCell}>{sec.name}</td>
                          <td>{sec.count}</td>
                          <td className={tone(sec.avgPct)}>{pctStr(sec.avgPct)}</td>
                          <td className={tone(sec.avgW1)}>{pctStr(sec.avgW1)}</td>
                          <td className={tone(sec.avgM1)}>{pctStr(sec.avgM1)}</td>
                          <td><span className={s.up}>{sec.advancers}</span> / <span className={s.down}>{sec.decliners}</span></td>
                          <td>{sec.top ? <>{sec.top} <span className={tone(sec.topPct)}>{pctStr(sec.topPct)}</span></> : "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {sector && (
                  <div className={s.tableWrap}>
                    <div className={s.sideTitle} style={{ marginBottom: 6 }}>
                      {sector} — members ({selectedMembers.length}) <small>click a row for chart and indicators</small>
                    </div>
                    <table className={s.table}>
                      <thead>
                        <tr>
                          <th>Stock</th><th>Last</th><th>Today</th><th>Week</th><th>1 month</th>
                          <th>Vol vs 20d</th><th>50 DMA</th><th>F&O</th>
                        </tr>
                      </thead>
                      <tbody>
                        {selectedMembers.map((x) => (
                          <tr key={x.symbol} onClick={() => openSymbol(x.symbol)}>
                            <td><span className={s.symCell}>{x.symbol}</span><span className={s.nameCell}>{x.name}</span></td>
                            <td>{n2(x.ltp)}</td>
                            <td className={tone(x.changePct)}>{pctStr(x.changePct)}</td>
                            <td className={tone(x.w1)}>{pctStr(x.w1)}</td>
                            <td className={tone(x.m1)}>{pctStr(x.m1)}</td>
                            <td>{x.volRatio != null ? `${n2(x.volRatio)}×` : "—"}</td>
                            <td className={x.above50 == null ? "" : x.above50 ? s.up : s.down}>
                              {x.above50 == null ? "—" : x.above50 ? "Above" : "Below"}
                            </td>
                            <td>{x.hasFno ? <span className={`${s.pill} ${s.pillFno}`}>F&O</span> : "—"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>

            {/* ── sidebar ── */}
            <div className={s.sideCol}>
              <div className={s.sideCard}>
                <h3 className={s.sideTitle}>Market pulse <small>{rangeLabel}</small></h3>
                <div className={s.kv}><span>NIFTY 50</span><span className={tone(nifty?.changePct)}>{nifty ? `${n2(nifty.ltp)} · ${pctStr(nifty.changePct)}` : "—"}</span></div>
                <div className={s.kv}><span>Advancing</span><span className={s.up}>{ov.breadth.advances} / {ov.breadth.total} ({ov.breadth.advPct}%)</span></div>
                <div className={s.kv}><span>Top sector</span><span className={s.up}>{topSector ? `${topSector.name} ${pctStr(sectorVal(topSector))}` : "—"}</span></div>
                <div className={s.kv}><span>Weakest sector</span><span className={s.down}>{weakSector ? `${weakSector.name} ${pctStr(sectorVal(weakSector))}` : "—"}</span></div>
                <div className={s.kv}><span>Data label</span><span><span className={s.tagMock}>{ov.meta.dataLabel}</span></span></div>
                <div className={s.kv}><span>Latest bar</span><span>{istTs(ov.meta.latestBarTs)}</span></div>
              </div>

              <div className={s.sideCard}>
                <h3 className={s.sideTitle}>Watchlist <small>{ov.watchlist.length} symbols</small></h3>
                {ov.watchlist.map((w: any) => (
                  <button key={w.symbol} className={s.watchRow} disabled={!w.available}
                    onClick={() => w.available && openSymbol(w.symbol)}>
                    <span className={s.watchSym}>{w.symbol}</span>
                    <span className={s.muted}>{w.available ? n2(w.ltp) : "no bars"}</span>
                    <span className={tone(w.changePct)}>{w.available ? pctStr(w.changePct) : "—"}</span>
                  </button>
                ))}
                {!ov.watchlist.length && <div className={s.notice}>No watchlist is stored in Settings yet.</div>}
              </div>

              <div className={s.sideCard}>
                <h3 className={s.sideTitle}>Strategy library <small>Alpha OS DB</small></h3>
                {strategyLib ? (
                  <>
                    <div className={s.kv}><span>Stored strategies</span><span>{strategyLib.strategies?.length ?? 0}</span></div>
                    {(strategyLib.strategies ?? []).slice(0, 4).map((st: any) => (
                      <div key={st.id} className={s.kv}>
                        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: 190 }}>{st.name}</span>
                        <span className={s.tagMock}>{st.status}</span>
                      </div>
                    ))}
                    <button className={`${s.btn} ${s.btnPrimary}`} style={{ width: "100%", justifyContent: "center", marginTop: 8 }}
                      onClick={() => go("lab")}>
                      <FlaskConical size={13} /> Open Backtest Lab
                    </button>
                  </>
                ) : (
                  <div className={s.notice}>Strategy library unavailable — sign in to load /api/strategies.</div>
                )}
              </div>

              <div className={s.sideCard}>
                <h3 className={s.sideTitle}>Paper &amp; risk <small>live Alpha OS state</small></h3>
                {paper?.account ? (
                  <>
                    <div className={s.kv}><span>Paper equity</span><span>₹{n2(paper.account.equity, 0)}</span></div>
                    <div className={s.kv}><span>Today P&amp;L</span><span className={tone(paper.account.todayPnl)}>₹{n2(paper.account.todayPnl, 0)}</span></div>
                    <div className={s.kv}><span>Open positions</span><span>{paper.positions?.length ?? 0}</span></div>
                  </>
                ) : <div className={s.kv}><span>Paper account</span><span className="muted">unavailable</span></div>}
                {risk?.config ? (
                  <div className={s.kv}><span>Kill switch</span><span className={risk.config.killSwitch ? s.down : s.up}>{risk.config.killSwitch ? "ON" : "OFF"}</span></div>
                ) : null}
                <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
                  <button className={s.btn} style={{ flex: 1, justifyContent: "center" }} onClick={() => go("paper")}><Wallet size={13} /> Paper</button>
                  <button className={s.btn} style={{ flex: 1, justifyContent: "center" }} onClick={() => go("risk")}><ShieldCheck size={13} /> Risk</button>
                </div>
              </div>

              <div className={s.sideCard}>
                <h3 className={s.sideTitle}>Open in Alpha OS <small>existing modules</small></h3>
                <div className={s.linkGrid}>
                  <button className={s.linkBtn} onClick={() => go("scanner")}><ScanSearch size={13} /> Scanner</button>
                  <button className={s.linkBtn} onClick={() => go("committee")}><Gavel size={13} /> AI Committee</button>
                  <button className={s.linkBtn} onClick={() => go("fno")}><Layers size={13} /> F&amp;O Research</button>
                  <button className={s.linkBtn} onClick={() => go("monitor")}><Activity size={13} /> Market Monitor</button>
                  <button className={s.linkBtn} onClick={() => go("regime")}><LineIcon size={13} /> Regime Monitor</button>
                  <button className={s.linkBtn} onClick={() => go("models")}><LineIcon size={13} /> ML Models</button>
                  <button className={`${s.linkBtn} ${s.linkBtnWide}`} onClick={() => go("lab")}>
                    <FlaskConical size={13} /> Backtest Lab &amp; strategy tournament
                  </button>
                </div>
              </div>

              <div className={s.sideCard}>
                <h3 className={s.sideTitle}>Data status</h3>
                <div className={s.kv}><span>Source label</span><span><span className={s.tagMock}>{ov.meta.dataLabel}</span></span></div>
                <div className={s.kv}><span>Instruments</span><span>{ov.meta.instrumentCount}</span></div>
                <div className={s.kv}><span>Stored daily bars</span><span>{ov.meta.barCount.toLocaleString("en-IN")}</span></div>
                <div className={s.kv}><span>Generated</span><span>{istTs(ov.meta.generatedAt, true)}</span></div>
                <div className={s.notice} style={{ marginTop: 8 }}>{ov.meta.note}</div>
              </div>
            </div>
          </div>

          <div className={s.footNote}>
            Market Lab design and CSS adapted from{" "}
            <a href="https://github.com/heysanjeevv/market-lab" target="_blank" rel="noopener noreferrer">
              heysanjeevv/market-lab
            </a>{" "}
            (MIT License, Copyright (c) 2026 Market Lab contributors). Market data, indicators, strategies, backtesting,
            paper trading, portfolio, F&amp;O, risk and agents are served by existing Alpha OS services.
          </div>
        </div>
      )}

      {/* ── stock chart modal (Market Lab modal equivalent) ── */}
      {symbol && (
        <div className={s.overlay} onClick={() => setSymbol(null)}>
          <div className={s.modal} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={`${symbol} detail`}>
            <div className={s.modalHead}>
              <div>
                <h2 className={s.modalTitle}>{modal?.instrument?.name ?? symbol}</h2>
                <div className={s.modalSub}>
                  {symbol} · {modal?.instrument?.exchange ?? "NSE"} · {modal?.instrument?.sector ?? "—"}
                  {modal?.instrument?.hasFno ? " · F&O enabled" : ""}
                </div>
                {modal?.metrics && (
                  <div className={s.modalPrice}>
                    {n2(modal.metrics.ltp)}{" "}
                    <span className={tone(modal.metrics.changePct)} style={{ fontSize: 13 }}>
                      {pctStr(modal.metrics.changePct)} ({modal.metrics.change != null ? `${modal.metrics.change >= 0 ? "+" : ""}${n2(modal.metrics.change)}` : "—"})
                    </span>{" "}
                    <span className={s.tagMock}>{modal.metrics.source ?? "no bars"}</span>
                  </div>
                )}
              </div>
              <button className={s.modalClose} onClick={() => setSymbol(null)} aria-label="Close"><X size={16} /></button>
            </div>

            {modalLoading && <div className={s.boot}>Loading {symbol} from Alpha OS…</div>}
            {modalErr && <div className={`${s.notice} ${s.noticeErr}`} style={{ marginTop: 10 }}>DATA UNAVAILABLE: {modalErr}</div>}

            {modal && (
              <>
                <div className={s.modalTabs}>
                  <button className={`${s.tab} ${tf === "1d" ? s.tabOn : ""}`} onClick={() => setTf("1d")}>
                    1D · {modal.dailyBars?.length ?? 0} bars
                  </button>
                  <button className={`${s.tab} ${tf === "5m" ? s.tabOn : ""}`} onClick={() => setTf("5m")}
                    disabled={!modal.intradayBars?.length}>
                    5M · {modal.intradayBars?.length ?? 0} bars
                  </button>
                  <span className={s.spacer} />
                  <span className={s.hint}>Last bar: {istTs(modal.metrics?.lastBarTs, true)} IST</span>
                </div>

                <div className={s.chartBox}>
                  {modalBars.length > 1 ? (
                    <PriceChart bars={modalBars} height={320} title={`${symbol} · ${tf === "1d" ? "Daily" : "5-minute"} · source ${modal.metrics?.source ?? "—"} · Alpha OS / TradingView lightweight-charts`} />
                  ) : (
                    <div className={s.notice}>No stored {tf === "1d" ? "daily" : "5-minute"} bars for {symbol}.</div>
                  )}
                </div>

                <div className={s.modalGrid}>
                  <div>
                    <div className={s.sideTitle}>Key statistics <small>{modal.instrument?.name}</small></div>
                    <div className={s.statGrid}>
                      <div className={s.stat}><div className={s.statLabel}>Last close</div><div className={s.statVal}>{n2(modal.metrics?.ltp)}</div></div>
                      <div className={s.stat}><div className={s.statLabel}>Change</div><div className={`${s.statVal} ${tone(modal.metrics?.changePct)}`}>{pctStr(modal.metrics?.changePct)}</div></div>
                      <div className={s.stat}><div className={s.statLabel}>Day high / low</div><div className={s.statVal}>{n2(modal.metrics?.dayHigh)} / {n2(modal.metrics?.dayLow)}</div></div>
                      <div className={s.stat}><div className={s.statLabel}>52W high</div><div className={s.statVal}>{n2(modal.metrics?.high52)}</div></div>
                      <div className={s.stat}><div className={s.statLabel}>52W low</div><div className={s.statVal}>{n2(modal.metrics?.low52)}</div></div>
                      <div className={s.stat}><div className={s.statLabel}>50 DMA</div><div className={`${s.statVal} ${modal.metrics?.above50 ? s.up : s.down}`}>{n2(modal.metrics?.sma50)}</div></div>
                      <div className={s.stat}><div className={s.statLabel}>Volume</div><div className={s.statVal}>{modal.metrics?.volume != null ? modal.metrics.volume.toLocaleString("en-IN") : "—"}</div></div>
                      <div className={s.stat}><div className={s.statLabel}>Market cap (₹ Cr)</div><div className={s.statVal}>{modal.instrument?.mcapCr != null ? n2(modal.instrument.mcapCr, 0) : "—"}</div></div>
                      <div className={s.stat}><div className={s.statLabel}>P/E</div><div className={s.statVal}>{modal.instrument?.peRatio != null ? n2(modal.instrument.peRatio, 1) : "—"}</div></div>
                      <div className={s.stat}><div className={s.statLabel}>Watchlist</div><div className={s.statVal}>{modal.inWatchlist ? "Yes" : "No"}</div></div>
                    </div>

                    <div className={s.sideTitle} style={{ marginTop: 12 }}>Technical snapshot <small>deterministic engine · daily bars</small></div>
                    {modal.indicators?.ok && snap ? (
                      <div className={s.statGrid}>
                        {[
                          ["RSI (14)", snap.rsi14 != null ? n2(snap.rsi14, 1) : "—"],
                          ["Trend (EMA 20/50)", snap.trend_ema ?? "—"],
                          ["MACD hist", n2(snap.macd?.hist, 3)],
                          ["ADX (14)", n2(snap.adx14, 1)],
                          ["ATR (14) / %", `${n2(snap.atr14)} · ${n2(snap.atr_pct)}%`],
                          ["SuperTrend", snap.supertrend ? `${snap.supertrend.direction > 0 ? "UP" : "DOWN"} @ ${n2(snap.supertrend.level)}` : "—"],
                          ["EMA 20 / 50", `${n2(snap.ema20)} / ${n2(snap.ema50)}`],
                          ["SMA 200", n2(snap.sma200)],
                          ["Return 5d / 20d", `${pctStr(snap.ret_5d)} / ${pctStr(snap.ret_20d)}`],
                          ["Return 60d", pctStr(snap.ret_60d)],
                          ["Volume ratio 20d", snap.vol_ratio_20 != null ? `${n2(snap.vol_ratio_20)}×` : "—"],
                          ["Pattern", snap.pattern ?? "none"],
                        ].map(([label, val]) => (
                          <div key={String(label)} className={s.stat}>
                            <div className={s.statLabel}>{label}</div>
                            <div className={s.statVal}>{val}</div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className={s.notice}>
                        Indicators unavailable: {modal.indicators?.error?.message ?? "engine snapshot not returned"}. No values are fabricated.
                      </div>
                    )}
                  </div>

                  <div>
                    <div className={s.sideTitle}>Options analytics <small>F&amp;O Research</small></div>
                    {modal.instrument?.hasFno ? (
                      !fno ? (
                        <button className={s.btn} onClick={() => loadFno(symbol)}>
                          <Layers size={13} /> Load F&amp;O snapshot (MOCK chain)
                        </button>
                      ) : fno.loading ? (
                        <div className={s.notice}>Loading option-chain metrics from the Alpha OS engine…</div>
                      ) : fno.error ? (
                        <div className={`${s.notice} ${s.noticeErr}`}>UNAVAILABLE: {fno.error}</div>
                      ) : (
                        <div className={s.fnoBox}>
                          <div className={s.kv}><span>Spot</span><span>{n2(fno.data?.spot)}</span></div>
                          <div className={s.kv}><span>Expiry</span><span>{fno.data?.expiry ?? "—"}</span></div>
                          <div className={s.kv}><span>Chain rows</span><span>{fno.data?.chain?.length ?? 0}</span></div>
                          <div className={s.kv}><span>Label</span><span><span className={s.tagMock}>{fno.data?.label ?? "MOCK"}</span></span></div>
                          {Object.entries(fno.data?.metrics ?? {})
                            .filter(([, v]) => typeof v === "number" || typeof v === "string")
                            .slice(0, 8)
                            .map(([k, v]) => (
                              <div key={k} className={s.kv}>
                                <span>{k.replace(/_/g, " ")}</span>
                                <span>{typeof v === "number" ? n2(v) : String(v)}</span>
                              </div>
                            ))}
                          <div className={s.notice} style={{ marginTop: 6 }}>{fno.data?.notice ?? "Simulated chain labelled MOCK."}</div>
                        </div>
                      )
                    ) : (
                      <div className={s.notice}>{symbol} is not in the labeled F&amp;O universe.</div>
                    )}

                    <div className={s.sideTitle} style={{ marginTop: 12 }}>Stored recommendations <small>{modal.recommendations?.length ?? 0}</small></div>
                    {modal.recommendations?.length ? (
                      modal.recommendations.map((r: any) => (
                        <div key={r.id} className={s.recRow}>
                          <b>{r.recommendation}</b> · {r.status} · {r.payload?.strategy ?? "—"}
                          <div className={s.muted}>
                            Entry {r.payload?.entry != null ? n2(r.payload.entry) : "—"} · SL {r.payload?.stop != null ? n2(r.payload.stop) : "—"} · T1 {r.payload?.target != null ? n2(r.payload.target) : "—"} · RR {r.payload?.rr != null ? n2(r.payload.rr) : "—"}
                          </div>
                        </div>
                      ))
                    ) : (
                      <div className={s.notice}>No stored recommendations for {symbol}. Run the AI Committee to create one.</div>
                    )}
                  </div>
                </div>

                <div className={s.modalActions}>
                  <button className={`${s.btn} ${s.btnPrimary}`} onClick={() => { setSymbol(null); go("committee"); }}>
                    <Gavel size={13} /> Send to AI Committee
                  </button>
                  <button className={s.btn} onClick={() => { setSymbol(null); go("scanner"); }}><ScanSearch size={13} /> Scanner</button>
                  <button className={s.btn} onClick={() => { setSymbol(null); go("lab"); }}><FlaskConical size={13} /> Backtest Lab</button>
                  <button className={s.btn} onClick={() => { setSymbol(null); go("fno"); }}><Layers size={13} /> F&amp;O Research</button>
                  <button className={s.btn} onClick={() => { setSymbol(null); go("paper"); }}><Wallet size={13} /> Paper Trading</button>
                  <button className={s.btn} onClick={() => { setSymbol(null); go("risk"); }}><ShieldCheck size={13} /> Risk</button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
