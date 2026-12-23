/**
 * SKILLS TAXONOMY — the allocation engine's rulebook (prompt §7).
 * A skill category maps to the departments that genuinely need it; keywords
 * drive discovery relevance matching. Shared capabilities are flagged so one
 * controlled version serves several departments instead of drifting copies.
 */
import type { DeptKey } from "@/lib/office/roster";

export interface SkillCategory {
  key: string;
  label: string;
  departments: DeptKey[];
  shared: boolean;
  keywords: string[]; // discovery relevance matching (repo name/description/topics/readme)
  searchQueries: string[]; // GitHub search queries for discovery cycles
}

export const SKILL_CATEGORIES: SkillCategory[] = [
  { key: "MARKET_DATA", label: "Financial data collection", departments: ["DATA_ENG"], shared: false, keywords: ["market data", "yahoo finance", "ohlcv", "quotes", "price feed", "websocket", "kite", "zerodha", "upstox", "nse", "bse"], searchQueries: ["nse india market data", "financial data api python"] },
  { key: "TECHNICAL_INDICATORS", label: "Technical indicators", departments: ["TECH_RESEARCH"], shared: false, keywords: ["technical indicators", "rsi", "macd", "vwap", "bollinger", "supertrend", "adx", "ta-lib", "pandas-ta"], searchQueries: ["technical indicators python", "ta lib indicators"] },
  { key: "PRICE_ACTION", label: "Price action and chart patterns", departments: ["TECH_RESEARCH"], shared: false, keywords: ["price action", "chart patterns", "candlestick", "support resistance", "harmonic patterns"], searchQueries: ["chart pattern recognition python"] },
  { key: "FUNDAMENTAL_ANALYSIS", label: "Financial statement analysis", departments: ["FUND_RESEARCH"], shared: false, keywords: ["fundamental analysis", "financial statements", "valuation", "dcf", "pe ratio", "earnings"], searchQueries: ["fundamental analysis python finance"] },
  { key: "QUANT_MODELLING", label: "Quantitative modelling", departments: ["QUANT_RESEARCH"], shared: false, keywords: ["quantitative", "statistical models", "ml finance", "sklearn", "walk-forward", "factor model"], searchQueries: ["quantitative finance python"] },
  { key: "FORECASTING", label: "Time-series forecasting", departments: ["QUANT_RESEARCH", "AI_RESEARCH"], shared: true, keywords: ["forecasting", "time series", "kronos", "prophet", "arima", "lstm", "transformer forecasting"], searchQueries: ["time series forecasting financial"] },
  { key: "OPTIONS_ANALYTICS", label: "Options analytics", departments: ["FNO_RESEARCH"], shared: false, keywords: ["options", "greeks", "implied volatility", "black-scholes", "option chain", "oi", "payoff"], searchQueries: ["options analytics python", "black scholes python"] },
  { key: "PORTFOLIO_OPTIMISATION", label: "Portfolio optimisation", departments: ["PORTFOLIO"], shared: false, keywords: ["portfolio optimisation", "markowitz", "efficient frontier", "capital allocation", "correlation"], searchQueries: ["portfolio optimization python"] },
  { key: "POSITION_SIZING", label: "Position sizing", departments: ["RISK_MGMT"], shared: false, keywords: ["position sizing", "kelly criterion", "risk management", "stop loss", "drawdown", "var", "stress test"], searchQueries: ["trading risk management python"] },
  { key: "BACKTESTING", label: "Backtesting frameworks", departments: ["BACKTESTING"], shared: false, keywords: ["backtesting", "backtest", "vectorbt", "quantstats", "walk forward", "simulation"], searchQueries: ["backtesting python framework"] },
  { key: "STRATEGY_VALIDATION", label: "Strategy validation", departments: ["STRATEGY_VALIDATION"], shared: false, keywords: ["out-of-sample", "overfitting", "walk-forward analysis", "cross validation", "deflated sharpe"], searchQueries: ["strategy validation overfitting"] },
  { key: "STRATEGY_RESEARCH", label: "Trading strategy research", departments: ["STRATEGY_RESEARCH"], shared: false, keywords: ["momentum", "mean reversion", "breakout", "trading strategy", "alpha"], searchQueries: ["trading strategies python"] },
  { key: "NEWS_ANALYSIS", label: "Market news analysis", departments: ["MARKET_INTEL"], shared: false, keywords: ["news", "sentiment analysis", "nlp finance", "summarization", "rag"], searchQueries: ["financial news sentiment python"] },
  { key: "MACRO_ANALYSIS", label: "Macroeconomic analysis", departments: ["MACRO"], shared: false, keywords: ["macroeconomics", "rbi", "central bank", "currencies", "fx", "economic calendar", "interest rates"], searchQueries: ["macroeconomic data python"] },
  { key: "CORPORATE_INTEL", label: "Corporate filings intelligence", departments: ["CORP_INTEL"], shared: false, keywords: ["corporate actions", "filings", "sec edgar", "earnings calls", "disclosures", "insider trading"], searchQueries: ["corporate filings data python"] },
  { key: "REGULATORY", label: "Regulatory monitoring", departments: ["COMPLIANCE"], shared: false, keywords: ["sebi", "regulatory", "compliance", "exchange notices", "circular"], searchQueries: ["sebi regulatory data"] },
  { key: "AGENT_ORCHESTRATION", label: "Agent orchestration", departments: ["EXEC", "AI_RESEARCH"], shared: true, keywords: ["multi-agent", "llm agents", "orchestration", "langgraph", "autogen", "crewai", "trading agents"], searchQueries: ["llm multi agent trading"] },
  { key: "KNOWLEDGE_RETRIEVAL", label: "RAG and knowledge retrieval", departments: ["KNOWLEDGE_QA"], shared: false, keywords: ["rag", "retrieval augmented", "vector database", "embeddings", "knowledge base"], searchQueries: ["rag knowledge retrieval"] },
  { key: "TESTING", label: "Testing frameworks", departments: ["KNOWLEDGE_QA", "STRATEGY_VALIDATION"], shared: true, keywords: ["testing", "pytest", "unit tests", "integration tests", "property testing"], searchQueries: ["python testing framework"] },
  { key: "SECURITY", label: "Security analysis", departments: ["KNOWLEDGE_QA", "COMPLIANCE"], shared: true, keywords: ["security", "vulnerability", "dependency audit", "sast", "static analysis"], searchQueries: ["security static analysis python"] },
  { key: "OBSERVABILITY", label: "Observability and LLM tracing", departments: ["KNOWLEDGE_QA"], shared: false, keywords: ["observability", "langfuse", "tracing", "telemetry", "monitoring"], searchQueries: ["llm observability tracing"] },
  { key: "SKILLS_DISCOVERY", label: "GitHub discovery tooling", departments: ["SKILLS_LAB"], shared: false, keywords: ["skill discovery", "github search", "repository mining", "awesome list"], searchQueries: ["github repository mining"] },
  { key: "AGENT_TRAINING", label: "Agent training and evaluation", departments: ["SKILLS_LAB", "AI_RESEARCH"], shared: true, keywords: ["agent evaluation", "benchmark", "agent training", "evals"], searchQueries: ["llm agent evaluation benchmark"] },
];

export const CATEGORY_BY_KEY: Record<string, SkillCategory> = Object.fromEntries(
  SKILL_CATEGORIES.map((c) => [c.key, c]),
);

/** Skills each department REQUIRES to fulfil its charter (gap analysis input). */
export const DEPT_REQUIRED_SKILLS: Record<DeptKey, string[]> = {
  EXEC: ["AGENT_ORCHESTRATION"],
  MARKET_INTEL: ["NEWS_ANALYSIS", "MARKET_DATA"],
  DATA_ENG: ["MARKET_DATA", "SECURITY"],
  MICROSTRUCTURE: ["MARKET_DATA", "TECHNICAL_INDICATORS"],
  TECH_RESEARCH: ["TECHNICAL_INDICATORS", "PRICE_ACTION"],
  FUND_RESEARCH: ["FUNDAMENTAL_ANALYSIS"],
  QUANT_RESEARCH: ["QUANT_MODELLING", "FORECASTING"],
  FNO_RESEARCH: ["OPTIONS_ANALYTICS"],
  RISK_MGMT: ["POSITION_SIZING"],
  PORTFOLIO: ["PORTFOLIO_OPTIMISATION"],
  STRATEGY_RESEARCH: ["STRATEGY_RESEARCH"],
  STRATEGY_VALIDATION: ["STRATEGY_VALIDATION", "TESTING"],
  BACKTESTING: ["BACKTESTING"],
  MACRO: ["MACRO_ANALYSIS"],
  CORP_INTEL: ["CORPORATE_INTEL"],
  COMPLIANCE: ["REGULATORY", "SECURITY"],
  AI_RESEARCH: ["FORECASTING", "AGENT_TRAINING"],
  KNOWLEDGE_QA: ["TESTING", "SECURITY", "OBSERVABILITY", "KNOWLEDGE_RETRIEVAL"],
  SKILLS_LAB: ["SKILLS_DISCOVERY", "AGENT_TRAINING"],
};
