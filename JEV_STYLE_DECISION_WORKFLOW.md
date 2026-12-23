# Jev-Style Decision Workflow

## 1. Provider abstraction

- `src/lib/chief/providers.ts` defines `runProvider(provider, ctx)`.
- Providers: `local-deterministic`, `alpha-llm`, `jev`.
- `providerStatus()` reports availability.

## 2. Jev provider (optional)

- Needs `JEV_API_URL` and `JEV_API_KEY`.
- Timeout 8 seconds.
- On failure or missing config, falls back to `local-deterministic`.
- Never mandatory. No hardcoded keys.
- Provider text is labelled as an assessment. It never changes numbers, action, or risk.

## 3. Local workflow (always available)

- `localDeterministicAssessment` produces a labelled assessment string.
- Used when Jev is unconfigured or fails.
- The decision remains complete and valid.

## 4. Provider result fields

- `requested`, `used`, `available`, `fallbackUsed`, `jevConfigured`, `assessment`, `note`.

## 5. Evidence discipline

- Provider assessments are clearly separated from independently calculated metrics.
- No LLM computes financial arithmetic.
- No unvalidated model prediction is treated as a guaranteed probability.

## 6. Verified behaviour

- Test: Jev provider unconfigured → decision still succeeds, `used === "local-deterministic"`, `fallbackUsed === true`.
- No external credentials are required for the platform to work.
