"""Optional ESP32-S3 hardware bridge (IMU, 2x SG90 servos, INMP441 mic).

Matches the endpoints found in the attached ESP32 Mic panel:
  GET /eye.json
  GET /servo.json
  GET /status.json
  GET /servo?id=<1|2>&a=<0..180>
  GET /servo/limits?id=<1|2>&lo=<0..180>&hi=<0..180>
  GET /servo/slew?id=<1|2>&dps=<0..1000>
  GET /servo/home

Reports real connection status and never generates simulated telemetry.
"""

from __future__ import annotations

import json
import time
from collections import deque
from pathlib import Path
from typing import Any, Deque, Dict, Optional

try:
    import httpx
except ImportError:
    httpx = None


def _normalize_base_url(url: str) -> str:
    cleaned = (url or "").strip().rstrip("/")
    if not cleaned:
        return ""
    if not cleaned.startswith(("http://", "https://")):
        cleaned = f"http://{cleaned}"
    return cleaned


class ESP32Bridge:
    """Proxies telemetry & servo commands to a real ESP32-S3 node if configured."""

    def __init__(self, data_dir: Path) -> None:
        self._config_path = data_dir / "esp32_config.json"
        self._data_dir = data_dir
        self._base_url: str = ""
        self._connected: bool = False
        self._last_error: Optional[str] = None
        self._last_sync_ts: Optional[int] = None
        self._eye: Optional[Dict[str, Any]] = None
        self._servo: Optional[Dict[str, Any]] = None
        self._status: Optional[Dict[str, Any]] = None
        self._peak_history: Deque[float] = deque(maxlen=60)
        self._load()

    def _load(self) -> None:
        if self._config_path.exists():
            try:
                raw = json.loads(self._config_path.read_text(encoding="utf-8"))
                if isinstance(raw, dict):
                    self._base_url = _normalize_base_url(str(raw.get("base_url", "")))
            except Exception:
                pass

    def _save(self) -> None:
        self._data_dir.mkdir(parents=True, exist_ok=True)
        self._config_path.write_text(
            json.dumps({"base_url": self._base_url}, indent=2, ensure_ascii=False),
            encoding="utf-8",
        )

    def configure(self, base_url: str) -> Dict[str, Any]:
        self._base_url = _normalize_base_url(base_url)
        self._connected = False
        self._last_error = None
        self._eye = None
        self._servo = None
        self._status = None
        self._peak_history.clear()
        self._save()
        return self.get_snapshot()

    def get_snapshot(self) -> Dict[str, Any]:
        avg_peak = None
        if self._peak_history:
            avg_peak = round(sum(self._peak_history) / len(self._peak_history), 1)
        return {
            "configured": bool(self._base_url),
            "base_url": self._base_url,
            "connected": self._connected,
            "error": self._last_error,
            "last_sync_ts": self._last_sync_ts,
            "eye": self._eye,
            "servo": self._servo,
            "status": self._status,
            "mic_peak_avg": avg_peak,
        }

    async def poll(self) -> Dict[str, Any]:
        if not self._base_url:
            self._connected = False
            self._last_error = None
            return self.get_snapshot()
        if httpx is None:
            self._connected = False
            self._last_error = "httpx is not installed"
            return self.get_snapshot()

        try:
            async with httpx.AsyncClient(timeout=2.0) as client:
                r_eye, r_srv, r_stat = (
                    await client.get(f"{self._base_url}/eye.json"),
                    await client.get(f"{self._base_url}/servo.json"),
                    await client.get(f"{self._base_url}/status.json"),
                )
                if r_eye.status_code == 200:
                    self._eye = r_eye.json()
                if r_srv.status_code == 200:
                    self._servo = r_srv.json()
                if r_stat.status_code == 200:
                    self._status = r_stat.json()
                    peak = self._status.get("peak")
                    if isinstance(peak, (int, float)):
                        self._peak_history.append(float(peak))
            self._connected = True
            self._last_error = None
            self._last_sync_ts = round(time.time() * 1000)
        except Exception as exc:
            self._connected = False
            self._last_error = str(exc)
        return self.get_snapshot()

    async def send_servo_angle(self, servo_id: int, angle: int) -> Dict[str, Any]:
        if servo_id not in (1, 2):
            raise ValueError("servo_id must be 1 or 2")
        if not (0 <= angle <= 180):
            raise ValueError("angle must be within 0..180")
        if not self._base_url:
            raise RuntimeError("ESP32 base URL is not configured")
        if httpx is None:
            raise RuntimeError("httpx is not installed")
        async with httpx.AsyncClient(timeout=2.5) as client:
            resp = await client.get(
                f"{self._base_url}/servo",
                params={"id": servo_id, "a": angle},
            )
            resp.raise_for_status()
        return {"ok": True, "id": servo_id, "angle": angle}

    async def send_servo_home(self) -> Dict[str, Any]:
        if not self._base_url:
            raise RuntimeError("ESP32 base URL is not configured")
        if httpx is None:
            raise RuntimeError("httpx is not installed")
        async with httpx.AsyncClient(timeout=2.5) as client:
            resp = await client.get(f"{self._base_url}/servo/home")
            resp.raise_for_status()
        return {"ok": True}

    async def send_servo_limits(self, servo_id: int, lo: int, hi: int) -> Dict[str, Any]:
        if servo_id not in (1, 2) or not (0 <= lo <= hi <= 180):
            raise ValueError("Invalid servo limits (require id in 1..2 and 0 <= lo <= hi <= 180)")
        if not self._base_url:
            raise RuntimeError("ESP32 base URL is not configured")
        async with httpx.AsyncClient(timeout=2.5) as client:
            resp = await client.get(
                f"{self._base_url}/servo/limits",
                params={"id": servo_id, "lo": lo, "hi": hi},
            )
            resp.raise_for_status()
        return {"ok": True, "id": servo_id, "lo": lo, "hi": hi}

    async def send_servo_slew(self, servo_id: int, dps: int) -> Dict[str, Any]:
        if servo_id not in (1, 2) or not (0 <= dps <= 1000):
            raise ValueError("Invalid slew rate")
        if not self._base_url:
            raise RuntimeError("ESP32 base URL is not configured")
        async with httpx.AsyncClient(timeout=2.5) as client:
            resp = await client.get(
                f"{self._base_url}/servo/slew",
                params={"id": servo_id, "dps": dps},
            )
            resp.raise_for_status()
        return {"ok": True, "id": servo_id, "dps": dps}
