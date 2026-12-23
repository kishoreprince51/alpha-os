"""Project Alpha — deterministic compute kernel.

Pure, testable modules. No database access, no network (except yahoo.py adapter),
no clock reads inside decision logic (time is always injected as an argument).
"""

__version__ = "1.0.0"


class EngineError(Exception):
    """Structured engine error surfaced as {"ok": false, "error": code}."""

    def __init__(self, code: str, detail: str = ""):
        super().__init__(f"{code}: {detail}" if detail else code)
        self.code = code
        self.detail = detail
