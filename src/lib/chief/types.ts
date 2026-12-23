/**
 * Chief Trading Agent — structured decision output (Alpha OS schema v1).
 * Deterministic code computes every number. LLM / optional external providers
 * may phrase explanations only and are labelled as provider assessments.
 */
export type ChiefAction = "BUY" | "SELL" | "HOLD" | "WAIT" | "NO_TRADE";

export type CandidateKind = "DIRECTIONAL" | "OPTIONS_SPREAD" | "WAIT";

export interface ChiefCandidate {
  id: string;
  kind: CandidateKind;
  label: string;
  side: "BUY" | "SELL" | "NONE";
  instrumentClass: "EQUITY" | "OPTION" | "MULTI_LEG" | "NONE";
  action: ChiefAction;
  valid: boolean;
  invalidReasons: string[];
  /** Entry / leg details. Every value comes from the engine or labelled data. */
  entry: number | null;
  stop: number | null;
  target: number | null;
  stopDistance: number | null;
  targetDistance: number | null;
  qty: number;
  lotSize: number | null;
  legs?: Array<{ option: "CE" | "PE"; side: "BUY" | "SELL"; strike: number; premium: number; lots: number; lotSize: number }>;
  maxLoss: number | null;
  maxProfit: number | null;
  rewardRiskRatio: number | null;
  probabilityOfProfit: number | null;
  probabilityMethodology: string;
  expectedValue: number | null;
  expectedValueNote: string;
  capitalRequired: number | null;
  capitalExposure: number | null;
  capitalFits: boolean;
  capitalDetail: string | null;
  chargesEstimate: number | null;
  slippageEstimate: number | null;
  liquidity: { ok: boolean; detail: string };
  regimeCompatibility: string;
  historicalPerformance: string;
  marketDataClassification: Record<string, unknown>;
  evidence: string[];
  contradictoryEvidence: string[];
  invalidationConditions: string[];
  riskVerdict: "APPROVED" | "REJECTED" | "MODIFIED";
  riskChecks: Array<{ name: string; ok: boolean; detail: string }>;
  score: number;
  scoreBreakdown: Record<string, number | string>;
  selected?: boolean;
}

export interface ChiefDecisionDocument {
  schema: "alpha_os_chief_decision_v1";
  decisionId: string;
  timestamp: string;
  exchange: string | null;
  instrument: string;
  instrumentName: string | null;
  marketDataClassification: {
    label: string;
    source: string;
    price: number | null;
    ts: string | null;
    stale: boolean;
    honesty: string;
  };
  timeframe: string;
  question: string;
  marketRegime: Record<string, unknown> | null;
  marketDirection: string | null;
  action: ChiefAction;
  selectedAction: string;
  selectedCandidateId: string | null;
  alternativeCandidates: Array<Record<string, unknown>>;
  probability: { estimate: number | null; methodology: string };
  confidence: { score: number; methodology: string };
  evidence: string[];
  contradictoryEvidence: string[];
  technicalIndicatorResults: Record<string, unknown> | null;
  strategySignals: Array<Record<string, unknown>>;
  optionsAnalytics: Record<string, unknown> | null;
  expectedReturn: { value: number | null; note: string };
  expectedRisk: { maxLoss: number | null; note: string };
  rewardRiskRatio: number | null;
  entryConditions: string[];
  stopLossConditions: string[];
  targetConditions: string[];
  positionSizing: { qty: number | null; riskAmount: number | null; method: string };
  estimatedTransactionCosts: { charges: number | null; slippage: number | null; total: number | null; source: string };
  riskManagement: {
    verdict: "APPROVED" | "REJECTED" | "MODIFIED";
    independent: true;
    checks: Array<{ name: string; ok: boolean; detail: string }>;
    canBeOverridden: false;
    note: string;
  };
  capital: Record<string, unknown>;
  finalStatus: string;
  explanation: string;
  invalidationConditions: string[];
  modelProvider: {
    requested: string;
    used: string;
    fallbackUsed: boolean;
    adieConfigured: boolean;
    providers: Array<Record<string, unknown>>;
    assessment?: string | null;
    note: string;
  };
  subordinateReports: Array<Record<string, unknown>>;
  candidates: ChiefCandidate[];
}
