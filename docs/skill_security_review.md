# Skill Security Review

_Generated 2026-12-06T20:05:55.618Z. Documents the security posture of every candidate skill in the registry. Policy (addendum §7): grade A → eligible for review; B → manual review required; C → rejected by default (owner exception required); D/F → rejected; missing grade → unverified, independent static inspection required. A security grade is an INPUT to the decision, never a guarantee. No skill is activated, executed or installed without Owner approval._

## Gate distribution

| Gate / pipeline | Count |
|---|---:|
| ELIGIBLE_FOR_REVIEW | 1 |
| REJECT | 1 |
| REJECT_DEFAULT | 1 |
| UNVERIFIED_INSPECT_SOURCE | 1 |

## Candidate-by-candidate review

| Skill | Provider | Grade | Gate | Status | Licence | Source | Evaluation verdict |
|---|---|---|---|---|---|---|---|
| Ungraded Skill | SKILLSDIRECTORY | — | UNVERIFIED_INSPECT_SOURCE | PENDING_EVALUATION | unverified | https://github.com/mockorg/ungraded | not evaluated yet |
| Grade C Helper | SKILLSDIRECTORY | C | REJECT_DEFAULT | REJECTED | GPL-3.0 | https://github.com/mockorg/grade-c | not evaluated yet |
| Risky Auto Installer | SKILLSDIRECTORY | D | REJECT | REJECTED | unverified | https://github.com/mockorg/risky-installer | not evaluated yet |
| Alpha Indicator Suite | SKILLSDIRECTORY | A | ELIGIBLE_FOR_REVIEW | INTEGRATED | MIT | https://github.com/mockorg/alpha-indicators | HOLD (58/100) |

## Rejected candidates and reasons

- **Grade C Helper** (grade-c-helper) — Grade C (60-74): rejected by default; exception requires explicit Owner approval.
- **Risky Auto Installer** (risky-auto-installer) — Grade D: rejected (critical/significant security concerns).

## Standing rules (enforced in code)

- The Skills Manager has no trading, broker-secret, risk-limit or authentication powers (`src/lib/skills/permissions.ts`, fail closed).
- Untrusted skill code is never executed to inspect it; inspection is static, in isolated review.
- SkillsDirectory paid endpoints (semantic search, /api/v1/scan, MCP) are structurally blocked (`SD_PRO_BLOCKED_PATHS`).
- Deployment requires the full lifecycle: evaluation ≥75/100 → controlled training/testing → Manager review → CEO recommendation → Owner approval → versioned deploy with rollback anchor.
