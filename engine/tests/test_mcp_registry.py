"""Tests for alpha.mcp_registry — dynamic discovery, scopes, enforcement."""
import pytest

from alpha.mcp_registry import (
    McpToolRegistry, discover_from_transport, enabled_scopes,
)


TOOLS = [
    {"name": "list_strategies", "description": "List strategies", "permission": "READ",
     "inputSchema": {"type": "object", "properties": {}}},
    {"name": "run_backtest", "description": "Run a backtest", "permission": "BACKTEST",
     "inputSchema": {"type": "object", "properties": {"strategy_id": {"type": "string"}}}},
    {"name": "save_strategy", "description": "Save strategy", "permission": "WRITE",
     "inputSchema": {"type": "object", "properties": {"code": {"type": "string"}}}},
    {"name": "place_order", "description": "Place live order", "permission": "TRADE",
     "inputSchema": {"type": "object", "properties": {"symbol": {"type": "string"}}}},
]


def test_dynamic_discovery_not_hardcoded():
    reg = McpToolRegistry()
    resp = discover_from_transport(reg, lambda m, p: {"tools": TOOLS[:2]}, "quantdinger-mcp")
    assert resp["ok"] and resp["discovered"] == 2
    assert len(reg.all()) == 2
    reg2 = McpToolRegistry()
    discover_from_transport(reg2, lambda m, p: {"tools": TOOLS}, "quantdinger-mcp")
    assert len(reg2.all()) == 4  # discovered from actual tools/list output


def test_schemas_preserved_and_registry_fields():
    reg = McpToolRegistry()
    reg.discover("quantdinger-mcp", TOOLS)
    t = reg.get("run_backtest")
    assert t["input_schema"]["properties"]["strategy_id"]["type"] == "string"
    for field in ("tool_name", "description", "source_server", "input_schema", "output_schema",
                  "required_permission", "auth_required", "availability", "last_health_check",
                  "allowed_agents", "risk_classification"):
        assert field in t


def test_read_only_default_enforced():
    reg = McpToolRegistry()  # default READ only
    reg.discover("s", TOOLS)
    assert reg.can_invoke("list_strategies", "BOSS_AGENT", "READ")["allowed"] is True
    assert reg.can_invoke("run_backtest", "BOSS_AGENT", "READ")["reason"] == "SCOPE_BACKTEST_DISABLED"
    assert reg.can_invoke("save_strategy", "BOSS_AGENT", "READ")["reason"] == "SCOPE_WRITE_DISABLED"


def test_write_and_backtest_enabled_independently():
    reg = McpToolRegistry()
    reg.discover("s", TOOLS)
    assert reg.set_scopes("BACKTEST", True)["ok"] is True
    # backtest still needs approval
    assert reg.can_invoke("run_backtest", "BOSS_AGENT", "BACKTEST")["reason"] == "APPROVAL_REQUIRED"
    assert reg.can_invoke("run_backtest", "BOSS_AGENT", "BACKTEST", approval=True)["allowed"] is True
    # write still disabled until enabled
    assert reg.can_invoke("save_strategy", "BOSS_AGENT", "WRITE", approval=True)["reason"] == "SCOPE_WRITE_DISABLED"
    reg.set_scopes("WRITE", True)
    assert reg.can_invoke("save_strategy", "BOSS_AGENT", "WRITE", approval=True,
                          idempotency_key="idem-1")["allowed"] is True


def test_trade_permanently_disabled():
    reg = McpToolRegistry({"READ", "BACKTEST", "WRITE", "TRADE"})
    reg.discover("s", TOOLS)
    assert reg.can_invoke("place_order", "BOSS_AGENT", "TRADE", approval=True,
                          idempotency_key="x")["reason"] == "TRADE_DISABLED"
    assert reg.set_scopes("TRADE", True)["ok"] is False
    assert reg.get("place_order")["availability"] == "DISABLED"


def test_unknown_tool_and_agent_restriction():
    reg = McpToolRegistry()
    reg.discover("s", TOOLS, allowed_agents=["BOSS_AGENT"])
    assert reg.can_invoke("nope", "BOSS_AGENT", "READ")["reason"] == "UNKNOWN_TOOL"
    assert reg.can_invoke("list_strategies", "ROGUE_AGENT", "READ")["reason"] == "AGENT_NOT_ALLOWED"


def test_invoke_calls_transport_only_when_allowed():
    reg = McpToolRegistry()
    reg.discover("s", TOOLS)
    calls = []
    def transport(method, params):
        calls.append((method, params))
        return {"content": "ok"}
    ok = reg.invoke(transport, "list_strategies", {}, agent="BOSS_AGENT", scope="READ")
    assert ok["ok"] is True and calls[0][0] == "tools/call"
    denied = reg.invoke(transport, "run_backtest", {}, agent="BOSS_AGENT", scope="READ")
    assert denied["ok"] is False and len(calls) == 1  # transport not called when denied
    assert reg.invocations[-1]["allowed"] is False


def test_enabled_scopes_default_and_trade_stripped():
    assert enabled_scopes(None) == {"READ"}
    assert "TRADE" not in enabled_scopes(["READ", "TRADE", "BACKTEST"])
