"""Completeness and integrity tests for the exhaustive QuantDinger audit."""
from __future__ import annotations

import csv
import hashlib
import json
import re
from collections import Counter
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
CACHE = ROOT / "data" / "qd_catalog_cache"

# The scraped catalog cache is a local audit artifact and is intentionally NOT
# committed (see .gitignore). Tests that compare against it skip on a clean
# clone instead of failing; they still run wherever the cache is present.
CACHE_AVAILABLE = CACHE.is_dir() and any(CACHE.glob("strategies-page-*.html"))
cache_required = pytest.mark.skipif(
    not CACHE_AVAILABLE,
    reason="local QuantDinger catalog cache not present (audit artifact, not committed)",
)

ALLOWED_STATUSES = {
    "PRESENT_AND_TESTED", "PRESENT_BUT_NOT_TESTED", "PARTIALLY_IMPLEMENTED",
    "PRESENT_BUT_NOT_CONNECTED_TO_AGENT", "MISSING", "INCOMPATIBLE", "BLOCKED_BY_LICENSE",
    "BLOCKED_BY_DEPENDENCY", "BLOCKED_BY_DATA", "SOURCE_NOT_FOUND", "DUPLICATE_OF_EXISTING",
    "REFERENCE_ONLY",
}
ALLOWED_DECISIONS = {"ADAPT", "REUSE", "REFERENCE_ONLY", "REJECT"}
ALLOWED_TEST_STATUS = {"VERIFIED", "FAILED", "NOT_TESTED"}


def file_sha256(p: Path) -> str:
    """Line-ending-insensitive digest: the manifest hashes content, not the
    CRLF/LF transport form, so a clean clone matches a Windows working copy."""
    return hashlib.sha256(p.read_bytes().replace(b"\r\n", b"\n")).hexdigest()


def load_csv(name: str) -> list[dict]:
    with (ROOT / name).open(encoding="utf-8", newline="") as fh:
        return list(csv.DictReader(fh))


def load_json(name: str) -> dict:
    return json.loads((ROOT / name).read_text(encoding="utf-8"))


def cached_ids(kind: str) -> set[str]:
    """Catalog IDs parsed from cached listing pages (independent of index.json)."""
    pattern = re.compile(
        r'<a\s+class="listing"\s+href="([^"]+)"[^>]*>\s*<span\s+class="number">(\d+)</span>', re.S)
    ids: set[str] = set()
    for page in sorted(CACHE.glob(f"{kind}-page-*.html")):
        ids.update(m.group(2) for m in pattern.finditer(page.read_text(encoding="utf-8", errors="ignore")))
    return ids


@cache_required
def test_strategy_master_inventory_complete():
    rows = load_csv("QUANTDINGER_STRATEGY_MASTER_INVENTORY.csv")
    assert len(rows) == 205
    ids = [r["catalog_id"] for r in rows]
    assert len(set(ids)) == 205
    assert set(ids) == cached_ids("strategies")
    data = load_json("QUANTDINGER_STRATEGY_MASTER_INVENTORY.json")
    assert data["total"] == 205 and len(data["records"]) == 205
    assert {r["catalog_id"] for r in data["records"]} == set(ids)


@cache_required
def test_indicator_master_inventory_complete():
    rows = load_csv("QUANTDINGER_INDICATOR_MASTER_INVENTORY.csv")
    assert len(rows) == 444
    ids = [r["catalog_id"] for r in rows]
    assert len(set(ids)) == 444
    assert set(ids) == cached_ids("indicators")
    data = load_json("QUANTDINGER_INDICATOR_MASTER_INVENTORY.json")
    assert data["total"] == 444 and len(data["records"]) == 444
    assert {r["catalog_id"] for r in data["records"]} == set(ids)


@cache_required
def test_all_catalog_pages_and_details_captured():
    assert len(list(CACHE.glob("strategies-page-*.html"))) == 11
    assert len(list(CACHE.glob("indicators-page-*.html"))) == 23
    strat = load_csv("QUANTDINGER_STRATEGY_MASTER_INVENTORY.csv")
    ind = load_csv("QUANTDINGER_INDICATOR_MASTER_INVENTORY.csv")
    assert all(r["detail_captured"] == "Yes" for r in strat)
    assert all(r["detail_captured"] == "Yes" for r in ind)
    assert all(r["source_url"].startswith("https://") for r in strat)
    assert all(r["detail_url"].startswith("https://") for r in ind)
    assert all(r["github_path"].startswith("library/strategies/") for r in strat)
    assert all(r["github_path"].startswith("library/indicators/") for r in ind)


def test_required_strategy_fields_and_reconciliation():
    rows = load_csv("QUANTDINGER_STRATEGY_MASTER_INVENTORY.csv")
    required = ["catalog_id", "name", "description", "category", "source_url", "github_path",
                "commit", "license", "original_market", "timeframe", "indicators", "entry_rules",
                "exit_rules", "stop_loss", "take_profit", "position_sizing", "long_support",
                "short_support", "dependencies", "alpha_os_equivalent", "agent_availability",
                "presence_status", "indian_compatibility", "test_status", "final_decision"]
    for r in rows:
        for k in required:
            assert r[k].strip(), f"QD-STRAT-{r['catalog_id']} empty field {k}"
        assert r["presence_status"] in ALLOWED_STATUSES
        assert r["final_decision"] in ALLOWED_DECISIONS
        assert r["test_status"] in ALLOWED_TEST_STATUS
    counts = Counter(r["presence_status"] for r in rows)
    assert sum(counts.values()) == len(rows) == 205
    assert counts == {"PRESENT_BUT_NOT_CONNECTED_TO_AGENT": 205}


def test_required_indicator_fields_and_reconciliation():
    rows = load_csv("QUANTDINGER_INDICATOR_MASTER_INVENTORY.csv")
    required = ["catalog_id", "name", "category", "description", "detail_url", "github_path",
                "commit", "license", "inputs", "parameters", "outputs", "dependencies", "warmup",
                "repainting", "numerical_behavior", "alpha_os_equivalent", "presence_status",
                "agent_access", "chart_availability", "strategy_compatibility", "indian_suitability",
                "test_status", "final_decision"]
    for r in rows:
        for k in required:
            assert r[k].strip(), f"QD-IND-{r['catalog_id']} empty field {k}"
        assert r["presence_status"] in ALLOWED_STATUSES
        assert r["final_decision"] in ALLOWED_DECISIONS
        assert r["test_status"] in ALLOWED_TEST_STATUS
    counts = Counter(r["presence_status"] for r in rows)
    assert sum(counts.values()) == len(rows) == 444
    assert counts == {"PARTIALLY_IMPLEMENTED": 90, "MISSING": 354}


def test_comparison_and_coverage_agree_per_item():
    strat = {r["catalog_id"]: r for r in load_csv("QUANTDINGER_STRATEGY_MASTER_INVENTORY.csv")}
    ind = {r["catalog_id"]: r for r in load_csv("QUANTDINGER_INDICATOR_MASTER_INVENTORY.csv")}
    s_cmp = load_csv("STRATEGY_PRESENCE_COMPARISON.csv")
    i_cmp = load_csv("INDICATOR_PRESENCE_COMPARISON.csv")
    a_s = load_csv("TRADING_AGENT_STRATEGY_COVERAGE.csv")
    a_i = load_csv("TRADING_AGENT_INDICATOR_COVERAGE.csv")
    assert len(s_cmp) == 205 and len(a_s) == 205
    assert len(i_cmp) == 444 and len(a_i) == 444
    for r in s_cmp:
        assert r["presence_status"] == strat[r["catalog_id"]]["presence_status"]
        assert r["final_decision"] == strat[r["catalog_id"]]["final_decision"]
    for r in i_cmp:
        assert r["presence_status"] == ind[r["catalog_id"]]["presence_status"]
        assert r["final_decision"] == ind[r["catalog_id"]]["final_decision"]
    for r in a_s + a_i:
        assert r["agent_can_discover"] == "No"
        assert r["agent_can_invoke"] == "No"
        assert r["backtested"] == "No"
        assert r["paper_tested"] == "No"
        assert r["final_status"] in ALLOWED_STATUSES


def test_sources_exist_syntax_valid_and_chart_only():
    import ast
    strat = load_csv("QUANTDINGER_STRATEGY_MASTER_INVENTORY.csv")
    ind = load_csv("QUANTDINGER_INDICATOR_MASTER_INVENTORY.csv")
    assert len(strat) == 205 and len(ind) == 444
    for r in strat + ind:
        p = ROOT / r["local_path"]
        assert p.exists(), r["local_path"]
        ast.parse(p.read_text(encoding="utf-8"))
        assert r["syntax_valid"] == "Yes"
        assert file_sha256(p) == r["sha256"]
    for r in ind:
        assert r["chart_only_verified"] == "Yes"
        assert r["order_calls_in_source"] == "0"
    assert all(r["test_status"] == "NOT_TESTED" for r in strat + ind)


def test_source_manifest_matches_files():
    manifest = load_csv("QUANTDINGER_SOURCE_MANIFEST.csv")
    sources = [r for r in manifest if r["resource_type"] in ("strategy", "indicator")]
    assert len(sources) == 649
    assert len({(r["resource_type"], r["catalog_id"]) for r in sources}) == 649
    for r in sources[:20] + sources[-20:]:
        p = ROOT / r["local_path"]
        assert p.exists()
        assert file_sha256(p) == r["sha256"]
    lic = [r for r in manifest if r["resource_type"] == "license_file"]
    assert len(lic) >= 4
    assert any(r["local_path"] == "vendor/quantdinger/LICENSE" for r in lic)
    assert any(r["local_path"] == "vendor/quantdinger/library/README.md" for r in lic)


def test_deliverables_exist_and_queue_accounts_for_every_item():
    files = [
        "QUANTDINGER_STRATEGY_MASTER_INVENTORY.csv", "QUANTDINGER_STRATEGY_MASTER_INVENTORY.json",
        "QUANTDINGER_INDICATOR_MASTER_INVENTORY.csv", "QUANTDINGER_INDICATOR_MASTER_INVENTORY.json",
        "STRATEGY_PRESENCE_COMPARISON.csv", "INDICATOR_PRESENCE_COMPARISON.csv",
        "TRADING_AGENT_STRATEGY_COVERAGE.csv", "TRADING_AGENT_INDICATOR_COVERAGE.csv",
        "QUANTDINGER_SOURCE_MANIFEST.csv", "QUANTDINGER_LICENSE_AUDIT.md",
        "QUANTDINGER_SKILL_USAGE.md", "MISSING_STRATEGIES_REPORT.md", "MISSING_INDICATORS_REPORT.md",
        "PARTIALLY_INTEGRATED_RESOURCES.md", "INDIAN_MARKET_ADAPTATION_REPORT.md",
        "STRATEGY_VALIDATION_REPORT.md", "INDICATOR_VALIDATION_REPORT.md", "ML_RESEARCH_COVERAGE.md",
        "TRADING_AGENT_INTEGRATION_REPORT.md", "QUANTDINGER_FINAL_COVERAGE_REPORT.md",
        "ALPHA_OS_EXISTING_CAPABILITY_AUDIT.md", "ALPHA_OS_STRATEGY_INVENTORY.md",
        "ALPHA_OS_INDICATOR_INVENTORY.md", "TRADING_AGENT_CAPABILITY_AUDIT.md",
        "QUANTDINGER_INTEGRATION_BASELINE.md", "QUANTDINGER_INTEGRATION_QUEUE.csv",
    ]
    for f in files:
        p = ROOT / f
        assert p.exists() and p.stat().st_size > 100, f
    queue = load_csv("QUANTDINGER_INTEGRATION_QUEUE.csv")
    assert len(queue) == 649
    assert {q["resource_type"] for q in queue} == {"strategy", "indicator"}
    assert len({q["catalog_id"] for q in queue if q["resource_type"] == "strategy"}) == 205
    assert len({q["catalog_id"] for q in queue if q["resource_type"] == "indicator"}) == 444


def test_missing_indicators_report_lists_every_non_present_item():
    ind = load_csv("QUANTDINGER_INDICATOR_MASTER_INVENTORY.csv")
    report = (ROOT / "MISSING_INDICATORS_REPORT.md").read_text(encoding="utf-8")
    for r in ind:
        if r["presence_status"] in ("MISSING", "PARTIALLY_IMPLEMENTED"):
            assert f"| {r['catalog_id']} |" in report, r["catalog_id"]
    strat_report = (ROOT / "MISSING_STRATEGIES_REPORT.md").read_text(encoding="utf-8")
    for r in load_csv("QUANTDINGER_STRATEGY_MASTER_INVENTORY.csv"):
        assert f"| {r['catalog_id']} |" in strat_report, r["catalog_id"]
