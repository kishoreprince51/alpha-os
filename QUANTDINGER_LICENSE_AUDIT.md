# QuantDinger License and Security Audit

Audit date: 2026-12-18. Verified against local clone `vendor/quantdinger` at commit `b46e6a3e589d8f51a8b0232c99a8d0c48643a0de` and catalog source commit `7048fbad06db608720c0f819f989f839f845b2f9`.

## 1. Repository license

- Repository: https://github.com/OpenByteInc/QuantDinger
- Root license: Apache-2.0. Evidence: `vendor/quantdinger/LICENSE`, sha256 `1fdc4118b1ee6cb7c5eb15ad287663714e98cc1ff6797f66b2da2530bd7e1a12`.
- Root license first lines:                                  Apache License                            Version 2.0, January 2004                         http://www.apache.org/licenses/
- Version: `vendor/quantdinger/VERSION` = 5.6.1 (per baseline).
- Attribution and copyright notices are preserved; original files are unchanged in `vendor/quantdinger`.

## 2. Per-library license evidence

| Library | Per-library license file in clone | Library README statement | Public catalog license copy | Files with SPDX header | Files with copyright line |
|---|---|---|---|---|---|
| strategies (205 files) | Absent (no library/strategies/LICENSE.txt in clone) | `vendor/quantdinger/library/README.md`: "Unless a file states otherwise, content in this directory follows the repository's Apache-2.0 license." | Apache-2.0 text verified at https://www.quantdinger.com/strategies/LICENSE.txt (cached copy data/qd_catalog_cache/strategies-LICENSE.txt, sha256 5d558d67682de22e95ca5f2862739a2781a2cef3cceda1593a4553b410df3861) | 0 | 0 |
| indicators (444 files) | Absent (no library/indicators/LICENSE.txt in clone) | `vendor/quantdinger/library/README.md`: "Unless a file states otherwise, content in this directory follows the repository's Apache-2.0 license." | catalog indicators LICENSE.txt returned HTTP 404 on the public site | 0 | 0 |

Other license files in the clone: `vendor/quantdinger/LICENSE` (root Apache-2.0, sha256 `1fdc4118b1ee6cb7c5eb15ad287663714e98cc1ff6797f66b2da2530bd7e1a12`), `vendor/quantdinger/LICENSES` (directory), `vendor/quantdinger/mcp_server/LICENSE`, `vendor/quantdinger/cli/LICENSE`.

Verdict: all 205 strategies and 444 indicators are in the OpenByteInc/QuantDinger repository. The root LICENSE is Apache-2.0 and `vendor/quantdinger/library/README.md` states: "Unless a file states otherwise, content in this directory follows the repository's Apache-2.0 license.". The public catalog strategies license page is an Apache-2.0 copy (cached). No per-file license headers exist in the library files, and no separate unlicensed directory was found inside `library/strategies` or `library/indicators`. Verdict for reuse: `COMPATIBLE_WITH_ATTRIBUTION` (retain root LICENSE, library README notice and copyright notices when redistributing).

## 3. Dependency licenses

- Strategy files: no third-party imports found; code relies on the QuantDinger Strategy API V2 runtime (context, g, get_history, get_position, order_target_percent).
- Indicator files: pandas and numpy runtime globals; explicit standard-library import only `math` (9 files). pandas/numpy are BSD-3-Clause (not redistributed here).
- MCP server (`vendor/quantdinger/mcp_server`) is not executed or imported by Alpha OS; 80 tools are inventoried only.

## 4. Security scan of imported library source (static, text-level)

Patterns scanned across all 205 strategy files and 444 indicator files:

| Pattern | Files matched |
|---|---|
| subprocess | 0 |
| os_system | 0 |
| filesystem | 0 |
| network | 0 |
| eval_exec | 0 |
| credential_access | 0 |
| dynamic_import | 0 |

- No dangerous import, filesystem, network, subprocess, eval/exec, or credential-access pattern matched in any strategy or indicator file.

## 5. Controls applied

- Imported source is kept under `vendor/quantdinger` as inert files. It is not executed, not auto-imported into a broker path, and not given order placement rights.
- Alpha OS MCP registry defaults to read-only and trade tools stay disabled (`engine/alpha/mcp_registry.py`).
- No broker credentials are present in `.env`; live trading remains disabled.
- Any future execution of QD strategy code must run in an isolated runtime with no credential access.
