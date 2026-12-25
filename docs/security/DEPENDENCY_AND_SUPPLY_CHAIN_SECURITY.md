# Alpha OS — Dependency and Supply Chain Security

**Date:** 2026-12-25  
**Phase:** 6

## 1. JavaScript Dependencies

### 1.1 Audit Results

- **Tool**: `bun audit` (bun v1.4.4)
- **Packages checked**: 514
- **Vulnerabilities found**: 0
- **Last run**: 2026-12-25

### 1.2 Lockfile Integrity

- **Lockfile**: `bun.lockb` (Bun lockfile)
- **Status**: Committed to repository
- **Integrity**: Bun verifies lockfile on install

### 1.3 Dependency Overview

| Category | Examples | Count |
|---|---|---|
| Framework | next, react, react-dom | 3 |
| Database | @prisma/client, prisma | 2 |
| Validation | zod | 1 |
| HTTP | (built-in fetch) | 0 |
| Testing | vitest, @playwright/test | 2 |
| Build | typescript, tailwindcss | 2 |

### 1.4 Unpinned Dependencies

- **Production dependencies**: All pinned via lockfile
- **Dev dependencies**: All pinned via lockfile
- **No `*` or `latest` versions** in package.json

## 2. Python Dependencies

### 2.1 Audit Results

- **Tool**: `pip-audit -r requirements.txt`
- **Project dependencies**: 10 (numpy, pandas, scikit-learn, xgboost, scipy, pytest, fastapi, uvicorn, duckdb, optuna)
- **Vulnerabilities found**: 0
- **Last run**: 2026-12-25

### 2.2 Transitive Dependencies

The initial global `pip-audit` scan reported vulnerabilities in `pypdf`, `python-jose`, `setuptools`, `urllib3`, `weasyprint`, and `werkzeug`. These are **not** project dependencies (not in requirements.txt) and are not imported by the engine code. They are transitive or globally installed packages.

### 2.3 Engine Dependencies

| Package | Purpose | Version Constraint |
|---|---|---|
| numpy | Numerical computing | >=1.26 |
| pandas | Data manipulation | >=2.1 |
| scikit-learn | ML models | >=1.4 |
| xgboost | Gradient boosting | >=2.0 |
| scipy | Scientific computing | >=1.12 |
| pytest | Testing | >=8.0 |
| fastapi | HTTP API | >=0.110 |
| uvicorn | ASGI server | >=0.29 |
| duckdb | Analytical database | >=1.1 |
| optuna | Hyperparameter optimization | >=4.0 |

## 3. GitHub Actions Security

### 3.1 Workflow Permissions

- **File**: `.github/workflows/ci.yml`
- **Permissions**: Default (no explicit `permissions` block)
- **Recommendation**: Add explicit `permissions: contents: read` to minimize token scope

### 3.2 Third-Party Actions

- **Actions used**: `actions/checkout@v4`, `oven-sh/setup-bun@v2`, `actions/setup-python@v5`, `actions/upload-artifact@v4`
- **Pinning**: By major version tag (not SHA-pinned)
- **Recommendation**: Consider SHA-pinning for critical workflows

### 3.3 Secret Management

- **CI secrets**: Uses GitHub repository secrets for sensitive values
- **No hardcoded secrets**: Verified via source inspection
- **Placeholder values**: CI uses `AUTH_SESSION_SECRET: test-secret-with-at-least-32-chars` (not a real secret)

## 4. Secret Scanning

### 4.1 Manual Scan Results

- **Git history**: Only `.env.example` committed; no `.env` files
- **Source code**: No real API keys, tokens, or passwords found
- **Test scripts**: Only fake E2E tokens (documented as test fixtures)

### 4.2 Automated Scanning

- **GitHub secret scanning**: Not verified (requires GitHub Advanced Security)
- **Gitleaks**: Not run (not installed)
- **TruffleHog**: Not run (not installed)

**Recommendation**: Enable GitHub secret scanning in repository settings if available.

## 5. SAST (Static Application Security Testing)

### 5.1 TypeScript/JavaScript

- **Tool**: TypeScript compiler (tsc) with strict mode
- **Linting**: ESLint (if configured)
- **Status**: Type checking enforced in CI (`tsc --noEmit`)

### 5.2 Python

- **Tool**: No SAST tool configured (bandit not installed)
- **Recommendation**: Add `bandit` to CI for Python security scanning

## 6. SBOM (Software Bill of Materials)

- **Not generated**: No SBOM tool configured
- **Recommendation**: Add `syft` or `cyclonedx` to CI for SBOM generation

## 7. Security Test Evidence

- **bun audit**: 0 vulnerabilities on 514 packages (verified 2026-12-25)
- **pip-audit**: 0 vulnerabilities on project dependencies (verified 2026-12-25)
- **Secret scan**: No real credentials in Git history or source code (verified 2026-12-25)
- **Lockfile**: bun.lockb committed and verified by Bun on install
- **CI security**: LIVE_TRADING_ENABLED=false and ENABLE_LIVE_ORDER_EXECUTION=false enforced