"""WebSocket connection manager and structured event log bus."""

from __future__ import annotations

import asyncio
import time
from collections import deque
from typing import Any, Deque, Dict, List, Set

from fastapi import WebSocket


class WebSocketManager:
    """Tracks active WebSocket clients and broadcasts structured events."""

    def __init__(self, max_log_history: int = 300) -> None:
        self._clients: Set[WebSocket] = set()
        self._lock = asyncio.Lock()
        self._logs: Deque[Dict[str, Any]] = deque(maxlen=max_log_history)
        self._seq = 0

    @property
    def client_count(self) -> int:
        return len(self._clients)

    async def connect(self, websocket: WebSocket) -> None:
        await websocket.accept()
        async with self._lock:
            self._clients.add(websocket)

    async def disconnect(self, websocket: WebSocket) -> None:
        async with self._lock:
            self._clients.discard(websocket)

    async def broadcast(self, event_type: str, payload: Dict[str, Any]) -> None:
        message = {
            "type": event_type,
            "ts": round(time.time() * 1000),
            "data": payload,
        }
        async with self._lock:
            clients = list(self._clients)
        if not clients:
            return
        stale: List[WebSocket] = []
        for ws in clients:
            try:
                await ws.send_json(message)
            except Exception:
                stale.append(ws)
        if stale:
            async with self._lock:
                for ws in stale:
                    self._clients.discard(ws)

    async def emit_log(
        self,
        source: str,
        level: str,
        message: str,
        meta: Dict[str, Any] | None = None,
    ) -> Dict[str, Any]:
        self._seq += 1
        entry: Dict[str, Any] = {
            "id": self._seq,
            "ts": round(time.time() * 1000),
            "source": source.upper(),
            "level": level.lower(),
            "message": message,
        }
        if meta:
            entry["meta"] = meta
        self._logs.append(entry)
        await self.broadcast("log", entry)
        return entry

    def get_log_history(self, limit: int = 200) -> List[Dict[str, Any]]:
        if limit <= 0:
            return []
        return list(self._logs)[-limit:]

    def clear_logs(self) -> None:
        self._logs.clear()
