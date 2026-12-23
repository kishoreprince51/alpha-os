# GitHub Marketplace & Agent Skills Ecosystem Research Report

_Skills Intelligence & Workforce Development department — researched 2026-11-29. Sources were opened live (github.com pages, commit atom feeds, raw.githubusercontent.com, skills.sh, agentskills.io, marketplace listing pages). Facts only; anything unverifiable is marked. Star counts are popularity metadata — **never treated as security verification**._

## 1. Classification rule (applied to every discovery)

GitHub Marketplace officially provides **GitHub Actions** and **GitHub Apps** — it is not a catalogue of installable `SKILL.md` agent skills. Every discovery is classified before it can enter the skill registry:

| Type | Meaning |
|---|---|
| Agent Skill | Reusable agent instructions/workflow, usually a `SKILL.md` folder (agentskills.io format: metadata + instructions, optional `scripts/`, `references/`, `assets/`) |
| GitHub Action | Automation step inside GitHub Actions workflows |
| GitHub App | Integration with repositories/workflows |
| MCP Server | Tool interface an AI agent can call |
| Library/Framework | Software dependency used by an agent or application |
| Repository/Template | Source code or reusable project example |

## 2. GitHub Marketplace — verified listings (all fetched 200 on 2026-11-29)

The following are real, confirmed Marketplace **Apps** (publisher parsed where embedded in listing JSON; categories exactly as shown on the listing):

| Listing | Publisher (where parsed) | Category | Relevance to Project Alpha |
|---|---|---|---|
| CircleCI | circleci-public | continuous-integration, mobile-ci | CI/CD for the repo pipelines (DevOps) |
| Travis CI | — | continuous-integration, mobile-ci | CI alternative |
| Snyk | — | dependency-management, security | dependency vulnerability detection (QA/security) |
| SonarCloud (SonarQube Cloud) | — | code-quality, security | static code quality (QA) |
| Codacy | — | code-quality, code-review | automated code review (QA) |
| Codecov | — | code-quality, code-review | test-coverage reporting (QA) |
| Coveralls | — | code-quality, code-review | coverage history |
| CodeFactor | — | code-quality, code-review | continuous static review |
| GitGuardian | — | monitoring, security | secret detection (security/red-team) |
| Renovate | — | dependency-management, security | dependency update automation |
| Datadog | — | code-review, monitoring | observability |
| Zenhub | — | project-management | workflow coordination |
| Mergify | — | code-review, utilities | merge automation |
| Imgbot | — | code-quality | image optimisation (frontend assets) |
| Hound | — | code-review, continuous-integration | code review |
| LogRocket | — | (category not parsed) | frontend session monitoring |
| **Trivy Action** | aquasecurity | **GitHub Action** (marketplace/actions/trivy-action) | container/IaC vulnerability scanning |

Verified 404s (NOT on Marketplace as of 2026-11-29 — honest negatives): Sentry, New Relic, Lightrun, Loom, Planio, Dependabot (built into GitHub), gitleaks, Cypress, Applitools, BrowserStack, Grafana, Sauce Labs, Reviewable. GitHub Advanced Security/CodeQL is a GitHub-native product, not a Marketplace listing.

**How Marketplace tools support employees:** they operate on the *company infrastructure* (CI/CD, secret detection, dependency alerts, coverage) rather than on an agent's instruction set. The Skills Manager treats them as infrastructure recommendations for DevOps/QA — never as "Agent Skills" and never auto-installed.

## 3. Official Agent Skills repositories

| Repository | Facts (verified 2026-11-29) | Notes |
|---|---|---|
| `anthropics/skills` | 202,083★, 23,646 forks, pushed 2026-11-16; **no repo-level LICENSE file** (SPDX null); 19 skills in `skills/` incl. docx, pptx, xlsx, pdf, skill-creator, mcp-builder, frontend-design, webapp-testing; `skills/docx/LICENSE.txt` is Apache-2.0; per-skill licensing | Repo-wide licence must be resolved per-skill before any adoption |
| `google/skills` | 25,219★, Apache-2.0, pushed 2026-11-29; skills tree: ads, analytics, cloud, developers, identity, platform-devices; install `npx skills add google/skills` | Clean licence; Google-ecosystem focus |
| `vercel-labs/skills` | 41,326★, MIT, pushed 2026-11-27; the **skills CLI** (`npx skills`), powers skills.sh leaderboard | Tooling, not a skill pack |
| `vercel-labs/agent-skills` | 35,119★, pushed 2026-11-20; Vercel's official skill collection (react-best-practices, web-design-guidelines…); licence **UNVERIFIED** (no root LICENSE found) | Licence must be confirmed before any use |
| SKILL.md spec | agentskills.io: a skill is a folder with `SKILL.md` (name + description metadata at minimum) | The format our registry models as `kind=INSTALLABLE_SKILL` |

## 4. skills.sh ecosystem (discovery source, not an authority)

- Maintained by **Vercel**; installs via `npx skills add <owner/repo>`; ranking is based on anonymous CLI telemetry (install counts) — **a listing/leaderboard, not a certification**. Their own docs state routine security audits happen "but we cannot guarantee the quality or security of every skill listed".
- Scale observed 2026-11-29: top all-time installs include `find-skills` (vercel-labs/skills) 4.6M, `agent-browser` 1.8M, `frontend-design` (anthropics/skills) 1.2M, `skill-creator` 445.8K; publishers include mattpocock/skills, obra/superpowers, microsoft/azure-skills, supabase/agent-skills, prisma/skills, google/agents-cli.

## 5. Notable third-party SKILL.md repositories (facts only)

| Repository | Stars | Licence | Content |
|---|---|---|---|
| mattpocock/skills | 335,094 | MIT | 28 categories (engineering/productivity); SKILL.md presence verified |
| obra/superpowers | 329,385 | MIT | agentic skills framework & methodology |
| nextlevelbuilder/ui-ux-pro-max-skill | 155,714 | MIT | UI/UX design skill |
| juliusbrussee/caveman | 123,603 | Apache-2.0 | skill + local proxy for coding agents |
| pbakaus/impeccable | 118,700 | Apache-2.0 | design vocabulary skill |
| heygen-com/hyperframes | 92,319 | Apache-2.0 | AI video editor skills |
| ComposioHQ/awesome-claude-skills | 80,547 | UNVERIFIED | curated list |
| VoltAgent/awesome-agent-skills | 37,621 | MIT | 1000+ skills index |
| microsoft/azure-skills | 1,685 | MIT | official Azure agent skills |
| supabase/agent-skills | 3,158 | MIT | official Supabase skills |
| larksuite/cli | 18,247 | MIT | official Lark CLI with skills |

## 6. Finance / trading-relevant skills & MCP servers (verified to exist)

| Repository | Stars | Licence | Type | Relevance |
|---|---|---|---|---|
| agiprolabs/claude-trading-skills | 608 | MIT | Agent Skills (68 trading/DeFi/quant skills) | Options/quant/news desks (research-only candidates) |
| Bitget-AI/agent_hub | 236 | MIT | Agent Skills | crypto trading ops — low relevance (crypto, not NSE) |
| roman-rr/trading-skills | 132 | NOASSERTION | Agent Skills | live crypto signals — likely incompatible + licence unclear |
| ariadng/metatrader-mcp-server | 861 | MIT | MCP Server | MetaTrader bridge — incompatible with paper-only mandate |
| wshobson/maverick-mcp | 738 | MIT | MCP Server | Yahoo Finance data, TA, backtesting — relevant to DATA_ENG/TECH_RESEARCH |
| Alex2Yang97/yahoo-finance-mcp | 372 | MIT | MCP Server | market data — relevant |
| stefanoamorelli/sec-edgar-mcp | 390 | AGPL-3.0 | MCP Server | **copyleft — denied for integration** per our licence policy |
| QuantConnect/mcp-server | 82 | Apache-2.0 | MCP Server | quant backtesting — research reference |

All of these are **candidates only**. None has been integrated; each would need the full gate (licence, dependencies, network/credential access, prompt-injection surface, static inspection) and owner approval. Anything that would enable order placement (e.g. broker bridges) is **rejected by policy** regardless of quality: the Skills Manager can never obtain trading powers.

## 7. Employee-mapped research priorities (real roster, 57 employees / 19 departments)

| Department | Research focus discovered this cycle |
|---|---|
| CEO/management | decision-support, reporting, delegation skills |
| Market Intel (news/sentiment) | news extraction, event classification, source verification |
| Data Engineering | ingestion, validation, ETL; Marketplace: Renovate/Snyk for supply chain |
| Technical Research | indicators, price action, chart patterns |
| Fundamental Research | financial statement analysis, valuation (candidate found: Financial Statement Analyzer — unverified) |
| Quantitative Research | statistics, signal validation, factor research |
| F&O Research | option-chain analytics, Greeks, volatility |
| Risk Management | position sizing, drawdown monitoring (must stay read-only) |
| Red-team/security | prompt-injection defence, secret detection (Marketplace: GitGuardian, Trivy) |
| Backtesting | historical simulation, walk-forward |
| DevOps/QA | CI/CD, dependency scanning, coverage (Marketplace apps) |
| Skills Lab | skill discovery tooling itself (vercel-labs/skills CLI as reference) |

## 8. Standing evaluation rubric (unchanged by popularity)

Every candidate — wherever discovered — must pass: functional relevance → source authenticity → repository ownership → maintenance activity → licence compatibility → dependency/supply-chain risk → network/filesystem/credential access → shell execution & install scripts → prompt-injection risk → unpinned dependencies → data-exfiltration risk → compatibility with this app. Only then: recommendation → draft PR/proposal → isolated tests → owner approval → versioned install with rollback anchor.

## 9. Source URLs actually opened during this research

skills.sh + skills.sh/docs; agentskills.io; www.skillsdirectory.com/api-docs; github.com listing pages (circleci, travis-ci, snyk, sonarcloud, codacy, codecov, coveralls, codefactor, gitguardian, renovate, datadog, zenhub, mergify, imgbot, hound, logrocket, actions/trivy-action) and 25+ 404-probe slugs; repo pages & commit atom feeds for anthropics/skills, google/skills, vercel-labs/skills, vercel-labs/agent-skills, mattpocock/skills, obra/superpowers, microsoft/azure-skills, supabase/agent-skills, agiprolabs/claude-trading-skills, Bitget-AI/agent_hub, roman-rr/trading-skills, ariadng/metatrader-mcp-server, wshobson/maverick-mcp, stefanoamorelli/sec-edgar-mcp, Alex2Yang97/yahoo-finance-mcp, QuantConnect/mcp-server; raw files (anthropics README/THIRD_PARTY_NOTICES/docx LICENSE.txt, google LICENSE, vercel-labs LICENSE/README, mattpocock SKILL.md).
