"""MCP Tool Registry and connector helpers.

Dynamic discovery: tools come from the server's actual `tools/list` output — no
hardcoded catalog. Read-only by default; BACKTEST and WRITE scopes must be
enabled independently; TRADE is always disabled here. No imported MCP tool may
bypass Alpha OS authorization or deterministic risk checks.
"""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Callable

SCOPES = ("READ", "BACKTEST", "WRITE", "TRADE")
ALWAYS_DISABLED = {"TRADE"}
RISK_BY_SCOPE = {"READ": "READ_ONLY", "BACKTEST": "SIMULATION", "WRITE": "MUTATING", "TRADE": "TRADING"}


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def default_scopes() -> set[str]:
    return {"READ"}


def enabled_scopes(raw: list[str] | None = None) -> set[str]:
    s = set(x.upper() for x in (raw or ["READ"]))
    return (s & set(SCOPES)) - ALWAYS_DISABLED


class McpToolRegistry:
    def __init__(self, enabled: set[str] | None = None):
        self.enabled = enabled_scopes(list(enabled) if enabled else None)
        self._tools: dict[str, dict] = {}
        self.invocations: list[dict] = []

    # ── discovery ────────────────────────────────────────────────────────
    def discover(self, server: str, tools: list[dict], allowed_agents: list[str] | None = None) -> list[dict]:
        """Register tools from a real `tools/list` response.

        Each tool dict may carry: name, description, inputSchema/output_schema,
        permission (READ|BACKTEST|WRITE|TRADE), auth_required.
        """
        registered: list[dict] = []
        for t in tools:
            name = str(t.get("name") or "").strip()
            if not name:
                continue
            perm = str(t.get("permission") or "READ").upper()
            if perm not in SCOPES:
                perm = "READ"
            risk = RISK_BY_SCOPE[perm]
            available = perm in self.enabled and perm not in ALWAYS_DISABLED
            rec = {
                "tool_name": name,
                "description": str(t.get("description") or ""),
                "source_server": server,
                "input_schema": t.get("inputSchema") or t.get("input_schema") or {},
                "output_schema": t.get("outputSchema") or t.get("output_schema") or {},
                "required_permission": perm,
                "auth_required": bool(t.get("auth_required", False)),
                "availability": "AVAILABLE" if available else "DISABLED",
                "last_health_check": _now(),
                "allowed_agents": list(allowed_agents or ["BOSS_AGENT", "RESEARCH_AGENTS"]),
                "risk_classification": risk,
                "idempotency_required": risk in ("MUTATING", "TRADING"),
            }
            self._tools[name] = rec
            registered.append(rec)
        return registered

    def all(self) -> list[dict]:
        return list(self._tools.values())

    def get(self, name: str) -> dict | None:
        return self._tools.get(name)

    def set_scopes(self, scope: str, enabled: bool) -> dict:
        scope = scope.upper()
        if scope == "TRADE":
            return {"ok": False, "reason": "TRADE scope is permanently disabled in this build"}
        if enabled:
            self.enabled.add(scope)
        else:
            self.enabled.discard(scope)
        for t in self._tools.values():
            t["availability"] = "AVAILABLE" if (
                t["required_permission"] in self.enabled and t["required_permission"] not in ALWAYS_DISABLED
            ) else "DISABLED"
        return {"ok": True, "enabled": sorted(self.enabled)}

    # ── authorization ────────────────────────────────────────────────────
    def can_invoke(self, name: str, agent: str, scope: str, *,
                   capability_available: bool = True,
                   approval: bool = False, idempotency_key: str | None = None) -> dict:
        t = self._tools.get(name)
        if not t:
            return {"allowed": False, "reason": "UNKNOWN_TOOL"}
        if agent not in t["allowed_agents"]:
            return {"allowed": False, "reason": "AGENT_NOT_ALLOWED"}
        if t["required_permission"] == "TRADE":
            return {"allowed": False, "reason": "TRADE_DISABLED"}
        if t["required_permission"] not in self.enabled:
            return {"allowed": False, "reason": f"SCOPE_{t['required_permission']}_DISABLED"}
        if scope.upper() not in self.enabled:
            return {"allowed": False, "reason": f"SCOPE_{scope.upper()}_DISABLED"}
        if not capability_available:
            return {"allowed": False, "reason": "CAPABILITY_UNAVAILABLE"}
        if t.get("idempotency_required"):
            if not idempotency_key:
                return {"allowed": False, "reason": "IDEMPOTENCY_KEY_REQUIRED"}
            if not approval:
                return {"allowed": False, "reason": "APPROVAL_REQUIRED"}
        if t["required_permission"] in ("BACKTEST", "WRITE") and not approval:
            return {"allowed": False, "reason": "APPROVAL_REQUIRED"}
        return {"allowed": True, "reason": "ok", "risk_classification": t["risk_classification"]}

    def invoke(self, transport: Callable[[str, dict], dict], name: str, args: dict, *,
               agent: str, scope: str, capability_available: bool = True,
               approval: bool = False, idempotency_key: str | None = None) -> dict:
        gate = self.can_invoke(name, agent, scope, capability_available=capability_available,
                               approval=approval, idempotency_key=idempotency_key)
        if not gate["allowed"]:
            self.invocations.append({"at": _now(), "tool": name, "agent": agent,
                                     "allowed": False, "reason": gate["reason"]})
            return {"ok": False, "error": gate["reason"]}
        try:
            result = transport("tools/call", {"name": name, "arguments": args})
            self.invocations.append({"at": _now(), "tool": name, "agent": agent,
                                     "allowed": True, "idempotency_key": idempotency_key})
            return {"ok": True, "result": result}
        except Exception as e:
            self.invocations.append({"at": _now(), "tool": name, "agent": agent,
                                     "allowed": True, "error": str(e)[:200]})
            return {"ok": False, "error": f"TRANSPORT_ERROR: {e}"}


def discover_from_transport(registry: McpToolRegistry, transport: Callable[[str, dict], dict],
                           server: str, allowed_agents: list[str] | None = None) -> dict:
    """Call `tools/list` through a transport and register the returned tools."""
    resp = transport("tools/list", {})
    tools = resp.get("tools") if isinstance(resp, dict) else None
    if not isinstance(tools, list):
        return {"ok": False, "error": "BAD_TOOLS_LIST"}
    reg = registry.discover(server, tools, allowed_agents)
    return {"ok": True, "server": server, "discovered": len(reg), "tools": [r["tool_name"] for r in reg]}
