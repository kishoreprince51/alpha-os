"""Checkpoint management for replay recovery."""
from __future__ import annotations

import json
import os
from typing import Any, Optional
from datetime import datetime, timezone


class CheckpointManager:
    """Manage replay checkpoints for recovery."""

    def __init__(self, storage_dir: str = "data/replay_checkpoints"):
        self.storage_dir = storage_dir
        os.makedirs(storage_dir, exist_ok=True)
        self.checkpoints: list[dict] = []

    def save(self, session_id: str, checkpoint: dict) -> str:
        path = os.path.join(self.storage_dir, f"{session_id}_{checkpoint.get('index', 0)}.json")
        with open(path, "w") as f:
            json.dump(checkpoint, f, indent=2, default=str)
        self.checkpoints.append({"session_id": session_id, "path": path, "index": checkpoint.get("index", 0)})
        return path

    def load(self, session_id: str, index: Optional[int] = None) -> Optional[dict]:
        """Load a checkpoint. If index is None, load the latest."""
        files = sorted(
            [f for f in os.listdir(self.storage_dir)
             if f.startswith(session_id) and f.endswith(".json")],
        )
        if not files:
            return None
        if index is not None:
            target = f"{session_id}_{index}.json"
            if target in files:
                with open(os.path.join(self.storage_dir, target)) as f:
                    return json.load(f)
            return None
        # latest
        with open(os.path.join(self.storage_dir, files[-1])) as f:
            return json.load(f)

    def list_checkpoints(self, session_id: str) -> list[str]:
        return sorted(
            f for f in os.listdir(self.storage_dir)
            if f.startswith(session_id) and f.endswith(".json")
        )

    def delete(self, session_id: str) -> int:
        count = 0
        for f in os.listdir(self.storage_dir):
            if f.startswith(session_id) and f.endswith(".json"):
                os.remove(os.path.join(self.storage_dir, f))
                count += 1
        return count

    def restore_session_state(self, session: Any, checkpoint: dict) -> None:
        """Restore a ReplaySession from a checkpoint dict."""
        session.events_processed = checkpoint.get("events_processed", 0)
        # processor cursor
        if hasattr(session, "processor"):
            session.processor._cursor = checkpoint.get("index", 0)
