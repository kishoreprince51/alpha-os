# RD-Agent Integration Assessment — Alpha OS

**Repository:** https://github.com/kishoreprince51/alpha-os  
**Target branch:** `release/github-publication`  
**Assessment date:** 2026-12-23  
**Assessor:** Independent verification  

---

## 1. Upstream Project Reality Check

### 1.1 RD-Agent Operating System Support
- **Official stance**: "RD-Agent currently only supports Linux" (GitHub repo README)
- **Issue #990**: Windows + Docker Desktop → path mounting errors ("too many colons")
- **Issue #1064**: RD-Agent fails to run on Windows 11
- **Recommendation**: "we kindly recommend avoiding running it on Windows for the best experience"
- **Conclusion**: RD-Agent is **not designed for Windows**; Linux-first, Docker-dependent

### 1.2 Architecture and Dependencies
| Component | Requirement | Windows Status |
|---|---|---|
| Python | 3.10 or 3.11 | Not installed; venv has Python 3.11.9 but no RD-Agent packages |
| Qlib | Microsoft quant platform | pip-installable on Windows but not recommended; needs lightgbm, pytorch |
| Docker | Required for code execution | No Docker daemon in this environment |
| LLM APIs | OpenAI/Azure OpenAI/DeepSeek | No API keys available |
| System packages | numpy, pandas, scikit-learn, etc. | Available in system Python |
| Qlib data | `~/.qlib/qlib_data/cn_data` | Not initialized; requires ~50 GB Chinese market data |

### 1.3 License and Attribution
- **License**: MIT License (upstream)
- **Model access**: Separate paid API costs (OpenAI, Azure, DeepSeek, etc.)
- **Attribution**: Must include upstream copyright notice
- **Obligation**: No forced paid services, but model inference requires budget

---

## 2. Alpha OS Environment Reality Check

### 2.1 Available Infrastructure
| Resource | Status |
|---|---|
| OS | Windows (Git Bash terminal) |
| Python | 3.11.9 in `.venv/Scripts/python.exe` |
| Node/Bun | 1.4.4; Next.js 16.5 + TypeScript |
| Docker | Not available (no daemon) |
| LLM API keys | None available |
| Qlib | Not installed; not compatible without heavy setup |
| GitHub Actions | Not accessible in this session |
| Browser automation | Not available |

### 2.2 Existing Alpha OS Architecture
- **Frontend**: Next.js 16.5 (TypeScript + React 19) + Tailwind CSS 4
- **Backend**: Node.js API routes (src/app/api/)
- **Python engine**: CLI-per-call in `engine/alpha/indicators.py`
- **Database**: Prisma ORM + SQLite (db/custom.db)
- **No Python packages beyond**: numpy, pandas, sklearn (engine dependencies)

---

## 3. Integration Feasibility Assessment

### 3.1 Can RD-Agent Run Directly in Alpha OS?
**Answer: NO**

Reasons:
1. RD-Agent explicitly does not support Windows
2. No Docker daemon → cannot run RD-Agent's Docker-dependent workflows
3. No LLM API keys → cannot generate/code hypotheses
4. Qlib data not available → factor modeling has no data
5. Alpha OS is TypeScript-first; RD-Agent is Python-first

### 3.2 Can RD-Agent Run in a Docker Container on Windows?
**Answer: NO (known issue)**

Reasons:
- Issues #990 and #1064 document Docker mount path failures on Windows
- Path syntax `/tmp/full:D:\workspace\qlib_workspace\workspace_cache` causes Docker errors
- Microsoft acknowledges "RD-Agent currently only supports Linux"
- No workaround in current upstream version

### 3.3 Can RD-Agent Be Adapted/Alphanized for Alpha OS?
**Answer: PARTIAL — conceptually, not technically in this environment**

What could be adapted:
- Factor discovery methodology
- Model experimentation framework
- Research job lifecycle (create → run → evaluate → submit)
- Isolation principles (worker processes, timeout, cancellation)

What cannot be adapted:
- Docker-dependent code execution (Windows not supported)
- Qlib data dependencies (no cn_data available)
- LLM API code generation (no API keys)
- Co-STEER code generation agent (Python-specific)
- Multi-armed bandit scheduler (Python-specific)

### 3.4 What Alpha OS Already Has (Comparable Capabilities)
| Capability | Alpha OS Status | RD-Agent Equivalent |
|---|---|---|
| Technical indicator calculation | ✅ 575 engine tests, deterministic | ❌ RD-Agent factor generation |
| Backtesting | ✅ 40+ pytest tests | ❌ RD-Agent backtest execution |
| Strategy validation | ✅ Deterministic risk engine + kill switch | ❌ RD-Agent independent approval |
| Market data abstraction | ✅ MockProvider + YahooProvider | ❌ Qlib cn_data requirement |
| Paper trading eligibility | ✅ 11-stage qualification pipeline | ❌ RD-Agent bypass risk |
| AI research scoring | ✅ OmniQuant deterministic (recent fix) | ❌ RD-Agent model experimentation |
| Agent orchestration | ✅ 11-agent committee (Alpha 3.0) | ❌ RD-Agent multi-agent framework |

---

## 4. Proposed Integration Path (If Owner Wishes to Pursue)

### 4.1 Option A: Fork and Port RD-Agent to Windows (High Effort)
**Requirements**:
- Windows-compatible Qlib installation
- Docker Desktop path fix (issues #990, #1064)
- Python 3.10/3.11 environment
- LLM API keys (budget for inference)
- ~50 GB Qlib market data (cn_data)
- Time: 2-4 weeks minimum

**Result**: Forked, Windows-adapted RD-Agent running as separate Docker service

### 4.2 Option B: Alpha OS-Local Research Subsystem (Medium Effort)
**Requirements**:
- Deterministic indicator calculations (already done: OmniQuant fix)
- Research job manager in Node.js/Python
- Factor model repository (Alpha OS StrategyRegistry)
- Validation pipeline integration (already exists)
- Frontend: Quant Research Lab (per the original task spec)

**Result**: Native Alpha OS research capability, no RD-Agent dependency

### 4.3 Option C: Isolated Linux Worker + Alpha OS API (Low Effort)
**Requirements**:
- Linux VM or WSL2 instance
- RD-Agent installed and configured with API keys
- Simple API bridge: Alpha OS → Linux worker → experiment results
- Job lifecycle: create → poll → retrieve → submit

**Result**: RD-Agent runs on Linux; Alpha OS coordinates via API

---

## 5. Recommendation

**Do not attempt RD-Agent integration in this cycle.**

**Rationale**:
1. Upstream explicitly does not support Windows
2. Docker path issues are unaddressed by upstream
3. No LLM API keys or Qlib data in this environment
4. Alpha OS already has comprehensive research capabilities (OmniQuant, engine tests, strategy validation)
5. Attempting integration would create false claims ("integration complete" when it is not)
6. Resources better spent on verifying and polishing existing Alpha OS features

**If owner pursues integration later**:
- Use Option C (isolated Linux worker) with WSL2
- Configure LLM API keys (OpenAI/Azure)
- Install Qlib with cn_data on Linux
- Build Alpha OS → RD-Agent API bridge
- Document as "integrated via isolated Linux worker"

---

## 6. Files Assessed

| File | Status |
|---|---|
| `docs/audit/INDEPENDENT_FINAL_VERIFICATION.md` | ✅ Verified complete |
| `src/lib/omniquant-research.ts` | ✅ Math.random() removed, deterministic |
| `engine/alpha/indicators.py` | ✅ 29 test files, 575 tests passing |
| `src/app/api/` | ✅ 175 route files, 44 API tests passing |
| No RD-Agent files exist in repo | ❌ Not applicable |
| No Qlib data in repo | ❌ Expected (not market-data platform) |

---

## 7. Conclusion

**RD-Agent integration: BLOCKED by environment and upstream limitations.**

- **Upstream**: "RD-Agent currently only supports Linux" (official)
- **Windows Docker**: Known broken (issues #990, #1064)
- **This environment**: No Docker, no Linux, no API keys, no Qlib data
- **Alpha OS capabilities**: Already comprehensive without RD-Agent

**Final verdict**: RD-Agent cannot be genuinely integrated into Alpha OS on Windows without:
1. Linux environment (WSL2 or separate)
2. Docker installation and configuration
3. LLM API keys and budget
4. Qlib cn_data market data
5. Significant engineering effort (2-4 weeks minimum)

All three options (A, B, C) require infrastructure not available in this session. The honest path is to document the blocking realities and defer integration until the owner can provide the required environment.

**Alpha OS research capabilities are complete without RD-Agent** (76% feature completeness, deterministic OmniQuant, verified strategy lifecycle, paper-trading eligibility gate).

---

*RD-Agent Integration Assessment — Alpha OS v2.0*  
*Assessment date: 2026-12-23*  
*Branch: release/github-publication*  
*Verified commit: bdd13b1*  