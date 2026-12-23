# Chief Trading Decision Engine

## 1. Location

- `src/lib/chief/types.ts` — schema `alpha_os_chief_decision_v1`.
- `src/lib/chief/candidates.ts` — candidate generation, risk review, comparison.
- `src/lib/chief/chief.ts` — workflow, persistence, dashboard.
- `src/lib/chief/providers.ts` — provider abstraction.
- `src/lib/chief/boss.ts` — Boss overview and delegation.
- `src/app/api/chief/decision/route.ts` — API.

## 2. Workflow (15 steps)

1. Receive a trading question or market opportunity.
2. Identify exchange, instrument, timeframe, and trading context.
3. Collect verified market data (labelled MOCK/TEJ bars; stale prices block entries).
4. Request analysis from subordinate agents (market research, strategy, options, quant, ML, backtest, portfolio).
5. Generate valid trading candidates.
6. Evaluate every candidate using quantitative evidence.
7. Compare the candidates against WAIT / NO TRADE.
8. Calculate probabilities, expected outcomes, and confidence where supported.
9. Generate a structured decision.
10. Send the decision to the independent Risk Management Agent.
11. Receive risk approval, rejection, or modification.
12. Forward approved paper-trading instructions to Execution Agent.
13. Monitor the outcome.
14. Record actual results and evaluate decision quality.
15. Report the final result to Boss.

## 3. Decision output schema

Fields include: `decisionId`, `timestamp`, `exchange`, `instrument`, `marketDataClassification`, `timeframe`, `question`, `marketRegime`, `marketDirection`, `action`, `selectedAction`, `selectedCandidateId`, `alternativeCandidates`, `probability`, `confidence`, `evidence`, `contradictoryEvidence`, `technicalIndicatorResults`, `strategySignals`, `optionsAnalytics`, `expectedReturn`, `expectedRisk`, `rewardRiskRatio`, `entryConditions`, `stopLossConditions`, `targetConditions`, `positionSizing`, `estimatedTransactionCosts`, `riskManagement`, `capital`, `finalStatus`, `explanation`, `invalidationConditions`, `modelProvider`, `subordinateReports`, `candidates`.

## 4. Action values

`BUY / LONG`, `SELL / SHORT`, `HOLD`, `WAIT`, `NO TRADE`. WAIT and NO TRADE are valid and preferred when evidence is insufficient.

## 5. Candidate comparison

- Directional candidate (`C-DIR-1`).
- Options candidate (`C-OPT-1`, defined-risk spread).
- WAIT candidate (`C-WAIT`, always present).
- Only valid candidates (evidence + independent risk approval + capital fit) are eligible.
- Ties break in this order: `OPTIONS_SPREAD` → `DIRECTIONAL` → `WAIT`.

## 6. Probability and confidence

- `probability.estimate` is `null` with methodology "Not statistically justified ...". No fabricated probability.
- `confidence.score` is a deterministic evidence score (0–1), not a probability.

## 7. Risk review

- `riskManagement.independent === true`.
- `riskManagement.canBeOverridden === false`.
- Risk verdict is `APPROVED`, `MODIFIED`, or `REJECTED`.

## 8. Paper execution gate

- Execution happens only when `executePaper === true` AND action is `BUY` or `SELL` AND risk verdict is not `REJECTED` AND the candidate is valid.
- Rejected decisions never reach execution (`BLOCKED_BY_RISK`).

## 9. Persistence

- `ChiefDecision` table (append-only).
- `TradePlan` and `TradeEvent` records.
- `AuditLog` entry with action `CHIEF_DECISION`.
- Outcome evaluation via `evaluateChiefOutcomes` (links closed paper trades).
