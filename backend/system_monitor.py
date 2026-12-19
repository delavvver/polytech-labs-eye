"""Real system telemetry collector (CPU, RAM, uptime, platform)."""

from __future__ import annotations

import os
import platform
import time
from typing import Any, Dict

try:
    import psutil  # type: ignore
except ImportError:
    psutil = None


class SystemMonitor:
    """Provides real host & backend process metrics without mock values."""

    def __init__(self) -> None:
        self._started_at = time.time()
        self._psutil_available = psutil is not None
        if psutil is not None:
            # Prime non-blocking CPU percent measurement
            try:
                psutil.cpu_percent(interval=None)
            except Exception:
                pass

    @property
    def uptime_seconds(self) -> float:
        return round(time.time() - self._started_at, 1)

    def collect(self) -> Dict[str, Any]:
        data: Dict[str, Any] = {
            "uptime_s": self.uptime_seconds,
            "platform": f"{platform.system()} {platform.release()}",
            "python": platform.python_version(),
            "pid": os.getpid(),
            "psutil": self._psutil_available,
            "cpu_percent": None,
            "cpu_cores": os.cpu_count(),
            "memory_percent": None,
            "memory_used_mb": None,
            "memory_total_mb": None,
            "process_memory_mb": None,
        }

        if psutil is not None:
            try:
                data["cpu_percent"] = round(float(psutil.cpu_percent(interval=None)), 1)
                mem = psutil.virtual_memory()
                data["memory_percent"] = round(float(mem.percent), 1)
                data["memory_used_mb"] = round(mem.used / (1024 * 1024), 1)
                data["memory_total_mb"] = round(mem.total / (1024 * 1024), 1)
                proc = psutil.Process(os.getpid())
                data["process_memory_mb"] = round(proc.memory_info().rss / (1024 * 1024), 1)
            except Exception as exc:
                data["error"] = str(exc)

        return data
