# SECURITY & DEPENDENCY REMEDIATION

**Scope:** P0 of the remediation brief. Baseline: the independent A–Z audit
(`PROJECT_ALPHA_ULTIMATE_A_TO_Z_QA_BUNDLE.zip`, 2026-12-07) recorded
**102 vulnerabilities — 5 critical, 56 high, 36 moderate, 5 low**, and flagged
`next@16.1.3` as carrying a Windows-hosted unauthenticated RCE advisory.

**Method:** upgrade the framework to the latest *patched stable* release, update
direct dependencies with live advisories, then let `bun audit fix` move
transitive packages within their declared ranges. No `overrides` were added to
mask advisories and no audit ignore-list was used.

## Result

| Metric | Before | After |
|---|---:|---:|
| Total advisories | 102 | **3** |
| Critical | 5 | **0** |
| High | 56 | 3 |
| Moderate | 36 | 0 |
| Low | 5 | 0 |

Verified with `bun audit` (Bun 1.4.4, 511 packages checked).

## Package changes

| Package | Before | After | Reason |
|---|---|---|---|
| `next` | 16.1.3 | **16.5.0** | latest stable; fixes the 16.0.0–16.3.x advisories |
| `eslint-config-next` | 16.1.x | 16.5.0 | kept in lockstep with Next |
| `sharp` | 0.34.5 | 0.35.6 | libvips/libheif/librsvg CVEs (<0.35.5) |
| `zod` | 4.3.5 | 4.6.7 | oversized-collection memory exhaustion (<4.6.6) |
| `postcss` | 8.5.6 | 8.5.23 | sourceMappingURL arbitrary-file-read |
| `nanoid` | 3.3.x | 3.3.2x | integer overflow / infinite loop |
| `picomatch` | 4.0.3 | 4.0.4 | ReDoS via extglob quantifiers |
| `source-map-js` | 1.2.1 | 1.2.2 | indexed-section DoS |
| `cross-spawn` | 7.0.6 | 7.1.x | **critical** Windows batch-file command injection |

`react` / `react-dom` stayed at 19.2.3, which Next 16.5.0 supports. Prisma
stayed at 6.x.

## Verification (measured, not assumed)

| Check | Command | Result |
|---|---|---|
| TypeScript | `bunx tsc --noEmit` | exit 0 |
| Production build | `bun run build` (clean `.next`) | exit 0, all routes compiled |
| Audit | `bun audit` | 3 residual high (dev-only, see register) |
| Auth regression | live `/api/auth/*` session matrix | unchanged (see FINAL_END_TO_END_REPORT) |

## Residual risk

The 3 remaining advisories are all transitive dependencies of
`prisma > @prisma/config` (`deepmerge-ts` < 8.0.0, `effect` < 3.20.0/3.22.0).
`@prisma/config` pins those ranges, so they cannot be resolved without an
out-of-range override that would only hide the advisory.

- **Exposure:** Prisma CLI (`prisma generate`, schema/config parsing) at
  build/development time. They are not imported by the running Next.js server
  bundle and process no untrusted network input.
- **Mitigation:** tracked in `DEPENDENCY_VULNERABILITY_REGISTER.md`; revisit on
  the next Prisma minor that widens `@prisma/config`'s ranges.
- **Not claimed as fixed.** Not zero-day exploitable from application routes.

## Explicit non-claims

- CI scanners (Gitleaks, Trivy, CodeQL, Semgrep, SBOM) were **not** run — the
  binaries/daemon are absent on this host. This is recorded as BLOCKED, not PASS.
- This report does not assert the application is penetration-test-free; it
  asserts the dependency advisories were remediated and re-measured.
