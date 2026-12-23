"use client";

/**
 * DEPARTMENTS (the company's working rooms) — hosts the deep-dive research
 * views inside the office experience. No primary tab bar: rooms are opened by
 * clicking office hotspots or this directory. All original functionality is
 * preserved here, one level below the office.
 */
import * as React from "react";
import { motion, AnimatePresence } from "motion/react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { api, EASE_OUT } from "@/components/alpha/shared";
import { cn } from "@/lib/utils";
import { DEPARTMENT_VIEWS, DEPARTMENTS, type DeptKey } from "@/lib/office/roster";
import { Overview } from "@/components/alpha/overview";
import { MarketMonitor } from "@/components/alpha/market-monitor";
import { Scanner } from "@/components/alpha/scanner";
import { Committee } from "@/components/alpha/committee";
import { Recommendations } from "@/components/alpha/recommendations";
import { PaperTrading } from "@/components/alpha/paper";
import { RiskManagement } from "@/components/alpha/risk";
import { Leaderboard } from "@/components/alpha/leaderboard";
import { Providers, AuditLog, EventCalendar, Settings } from "@/components/alpha/system";
import { RegimeMonitor, ModelPerformance, FnoResearch, BacktestingLab, StrategyTournament } from "@/components/alpha/intelligence";
import {
  SkillsCentre, TrainingCentre, GithubIntel, ApprovalCentre, BudgetManagement,
  DepartmentHQ, ManagerComms, DecisionLedgerView, IntradayDesk,
} from "@/components/alpha/alpha3";
import { Workflows } from "@/components/alpha/workflows";
import { InvFinance, InvAssignments, InvReports } from "@/components/alpha/investment-office";
import {
  MdOverview, MdProviders, MdLiveMonitor, MdFnoMonitor, MdQualityCentre,
  MdHistoryCentre, MdConnections, MdAgentActivity,
} from "@/components/alpha/market-data-office";

export function DepartmentsDirectory({ onOpen }: { onOpen: (view: string) => void }) {
  const groups = Array.from(new Set(DEPARTMENT_VIEWS.map((d) => d.dept)));
  return (
    <div className="space-y-4">
      {groups.map((g) => (
        <div key={g}>
          <div className="mb-1.5 text-[10px] font-bold uppercase tracking-[0.18em] text-muted-foreground/70">
            {g === "OPS" ? "Operations & back office" : DEPARTMENTS[g as DeptKey].label}
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
            {DEPARTMENT_VIEWS.filter((d) => d.dept === g).map((d) => (
              <button key={d.key} onClick={() => onOpen(d.view)}
                className="card-lift rounded-lg border bg-card/60 px-3 py-2.5 text-left">
                <div className="text-[13px] font-medium">{d.label}</div>
                <div className="text-[10px] text-muted-foreground">
                  {g === "OPS" ? "back office" : DEPARTMENTS[g as DeptKey].blurb.slice(0, 52) + "…"}
                </div>
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export function DepartmentRoom({
  view, onBack, onSendToCommittee,
}: {
  view: string;
  onBack: () => void;
  onSendToCommittee: (symbol: string) => void;
}) {
  const label = DEPARTMENT_VIEWS.find((d) => d.view === view)?.label ?? view;
  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.38, ease: EASE_OUT }}
      className="space-y-3"
    >
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" size="sm" onClick={onBack}>← Office</Button>
        <h2 className="text-sm font-semibold tracking-tight">{label}</h2>
        <Badge variant="outline" className="text-[9px] text-muted-foreground">DEPARTMENT ROOM · RESEARCH TOOLING</Badge>
      </div>
      <DepartmentViewBody view={view} onSendToCommittee={onSendToCommittee} />
    </motion.div>
  );
}

function DepartmentViewBody({ view, onSendToCommittee }: { view: string; onSendToCommittee: (symbol: string) => void }) {
  switch (view) {
    case "overview": return <Overview go={() => {}} />;
    case "monitor": return <MarketMonitor />;
    case "scanner": return <Scanner onSendToCommittee={onSendToCommittee} />;
    case "committee": return <Committee />;
    case "recommendations": return <Recommendations />;
    case "fno": return <FnoResearch />;
    case "calendar": return <EventCalendar />;
    case "paper": return <PaperTrading refreshKey={0} />;
    case "risk": return <RiskManagement onKilled={() => {}} />;
    case "leaderboard": return <Leaderboard />;
    case "regime": return <RegimeMonitor />;
    case "models": return <ModelPerformance />;
    case "lab": return <BacktestingLab />;
    case "tournament": return <StrategyTournament />;
    case "providers": return <Providers />;
    case "workflows": return <Workflows />;
    case "audit": return <AuditLog />;
    case "settings": return <Settings />;
    // ── Alpha 3.0 rooms ──
    case "skills": return <SkillsCentre />;
    case "training": return <TrainingCentre />;
    case "github": return <GithubIntel />;
    case "approvals": return <ApprovalCentre />;
    case "budget": return <BudgetManagement />;
    case "departments": return <DepartmentHQ />;
    case "managercomms": return <ManagerComms />;
    case "ledger": return <DecisionLedgerView />;
    case "intraday": return <IntradayDesk />;
    // ── Market Data Engineering department rooms ──
    case "mdat-overview": return <MdOverview />;
    case "mdat-providers": return <MdProviders />;
    case "mdat-live": return <MdLiveMonitor />;
    case "mdat-fno": return <MdFnoMonitor />;
    case "mdat-quality": return <MdQualityCentre />;
    case "mdat-history": return <MdHistoryCentre />;
    case "mdat-connections": return <MdConnections />;
    case "mdat-activity": return <MdAgentActivity />;
    // ── Investment Office v4 rooms ──
    case "inv-finance": return <InvFinance />;
    case "inv-assignments": return <InvAssignments />;
    case "inv-reports": return <InvReports />;
    default: return <p className="text-sm text-muted-foreground">Unknown room.</p>;
  }
}
