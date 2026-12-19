"""Central digital eye state machine and persistent parameter store."""

from __future__ import annotations

import json
from copy import deepcopy
from pathlib import Path
from typing import Any, Dict

VALID_STATES = (
    "idle",
    "active",
    "listening",
    "processing",
    "error",
    "disconnected",
)

DEFAULT_EYE_SETTINGS: Dict[str, Any] = {
    # Appearance
    "size": 340,
    "scale": 1.0,
    "offsetX": 0,
    "offsetY": -18,
    "glowIntensity": 0.45,
    "detailLevel": 3,
    "animationSpeed": 1.0,
    # Behavior
    "pupilSpeed": 0.6,
    "pupilAmplitude": 0.65,
    "blinkInterval": 4.8,
    "blinkDuration": 0.16,
    "reactivity": 0.8,
    "idleBehavior": True,
    # Calibration
    "calibration": {
        "calibrated": False,
        "centerX": 0.0,
        "centerY": 0.0,
        "rangeX": 1.0,
        "rangeY": 1.0,
        "invertX": False,
        "invertY": False,
    },
}


def _clamp(value: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, value))


class EyeController:
    """Owns the current eye state and persisted appearance/behavior settings."""

    def __init__(self, data_dir: Path) -> None:
        self._data_dir = data_dir
        self._settings_path = data_dir / "eye_settings.json"
        self._state: str = "idle"
        self._state_reason: str = "System initialized"
        self._target: Dict[str, float] = {"x": 0.0, "y": 0.0}
        self._settings: Dict[str, Any] = self._load_settings()

    def _load_settings(self) -> Dict[str, Any]:
        merged = deepcopy(DEFAULT_EYE_SETTINGS)
        if not self._settings_path.exists():
            return merged
        try:
            raw = json.loads(self._settings_path.read_text(encoding="utf-8"))
            if isinstance(raw, dict):
                self._apply_dict(merged, raw)
        except Exception:
            pass
        return merged

    def _save_settings(self) -> None:
        self._data_dir.mkdir(parents=True, exist_ok=True)
        self._settings_path.write_text(
            json.dumps(self._settings, indent=2, ensure_ascii=False),
            encoding="utf-8",
        )

    def _apply_dict(self, target: Dict[str, Any], patch: Dict[str, Any]) -> None:
        bounds = {
            "size": (180.0, 560.0),
            "scale": (0.5, 1.8),
            "offsetX": (-400.0, 400.0),
            "offsetY": (-300.0, 300.0),
            "glowIntensity": (0.0, 1.0),
            "detailLevel": (1.0, 4.0),
            "animationSpeed": (0.2, 2.5),
            "pupilSpeed": (0.1, 2.0),
            "pupilAmplitude": (0.0, 1.0),
            "blinkInterval": (1.5, 15.0),
            "blinkDuration": (0.08, 0.5),
            "reactivity": (0.0, 1.0),
        }
        for key, (lo, hi) in bounds.items():
            if key in patch:
                try:
                    val = _clamp(float(patch[key]), lo, hi)
                    target[key] = int(round(val)) if key in ("size", "detailLevel", "offsetX", "offsetY") else round(val, 3)
                except (TypeError, ValueError):
                    pass

        if "idleBehavior" in patch:
            target["idleBehavior"] = bool(patch["idleBehavior"])

        if isinstance(patch.get("calibration"), dict):
            cal = target.setdefault("calibration", deepcopy(DEFAULT_EYE_SETTINGS["calibration"]))
            pcal = patch["calibration"]
            if "calibrated" in pcal:
                cal["calibrated"] = bool(pcal["calibrated"])
            for ck, (lo, hi) in (
                ("centerX", (-1.0, 1.0)),
                ("centerY", (-1.0, 1.0)),
                ("rangeX", (0.2, 2.0)),
                ("rangeY", (0.2, 2.0)),
            ):
                if ck in pcal:
                    try:
                        cal[ck] = round(_clamp(float(pcal[ck]), lo, hi), 4)
                    except (TypeError, ValueError):
                        pass
            for bk in ("invertX", "invertY"):
                if bk in pcal:
                    cal[bk] = bool(pcal[bk])

    def get_snapshot(self) -> Dict[str, Any]:
        return {
            "state": self._state,
            "reason": self._state_reason,
            "target": dict(self._target),
            "settings": deepcopy(self._settings),
            "valid_states": list(VALID_STATES),
        }

    def set_state(self, state: str, reason: str = "") -> Dict[str, Any]:
        normalized = state.strip().lower()
        if normalized not in VALID_STATES:
            raise ValueError(f"Unsupported eye state: {state}. Valid: {', '.join(VALID_STATES)}")
        self._state = normalized
        self._state_reason = reason or f"State switched to {normalized.upper()}"
        return self.get_snapshot()

    def set_target(self, x: float, y: float) -> Dict[str, float]:
        self._target = {
            "x": round(_clamp(float(x), -1.0, 1.0), 4),
            "y": round(_clamp(float(y), -1.0, 1.0), 4),
        }
        return dict(self._target)

    def update_settings(self, patch: Dict[str, Any]) -> Dict[str, Any]:
        self._apply_dict(self._settings, patch)
        self._save_settings()
        return deepcopy(self._settings)

    def reset_settings(self) -> Dict[str, Any]:
        self._settings = deepcopy(DEFAULT_EYE_SETTINGS)
        self._save_settings()
        return deepcopy(self._settings)
