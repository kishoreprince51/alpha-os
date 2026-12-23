# Independent Audit — Capital and Risk Report

Date: 2026-12-21.

## Observed controls

- Paper orders pass through `evaluateProposal` in `src/lib/risklib.ts`.
- Paper entries pass a budget gate in `src/lib/budget.ts`.
- Capital reservation and settlement exist in `src/lib/capital/ledger.ts`.
- Kill switch exists in risk configuration and paper order placement.
- Live capital is disabled by default and requires owner confirmation and a verified broker balance.

## Main database state

- `CapitalAccount` rows: 0.
- `OwnerApproval` rows: 0.
- No live capital is allocated.

## Tests run

- Engine suite: 546 passed, including risk-related tests.
- Auth unit tests: 28 passed.
- API integration test: failed before capital tests because it assumed no authentication.

## Not verified independently

- Concurrent order requests.
- Duplicate execution events.
- Partial fills under load.
- Restart recovery.
- Broker timeout handling.
- Worst-case exposure under multiple strategies.

## Conclusion

The paper capital and risk code is substantial and deterministic. Independent concurrency and failure-injection evidence is missing. The live authorization bypass is a separate critical defect.
