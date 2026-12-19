"""POLYTECH LABS / EYE CONTROL — FastAPI backend entrypoint."""

from __future__ import annotations

import asyncio
import json
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, Dict, Optional

from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from .ai_connector import AIConnector
from .camera import CameraManager
from .esp32_bridge import ESP32Bridge
from .eye_controller import EyeController
from .system_monitor import SystemMonitor
from .websocket_manager import WebSocketManager

ROOT_DIR = Path(__file__).resolve().parent.parent
FRONTEND_DIR = ROOT_DIR / "frontend"
DATA_DIR = ROOT_DIR / "data"

ws_manager = WebSocketManager()
eye_ctrl = EyeController(DATA_DIR)
camera_mgr = CameraManager()
ai_conn = AIConnector(DATA_DIR)
sys_mon = SystemMonitor()
esp32_bridge = ESP32Bridge(DATA_DIR)

_telemetry_task: Optional[asyncio.Task] = None


def _build_full_state() -> Dict[str, Any]:
    return {
        "eye": eye_ctrl.get_snapshot(),
        "camera": camera_mgr.get_status(),
        "ai": ai_conn.get_public_status(),
        "system": sys_mon.collect(),
        "ws_clients": ws_manager.client_count,
        "esp32": esp32_bridge.get_snapshot(),
    }


async def _telemetry_loop() -> None:
    last_cam_seq = -1
    last_cam_status = ""
    while True:
        try:
            await asyncio.sleep(1.0)
            if ws_manager.client_count == 0:
                continue

            sys_data = sys_mon.collect()
            cam_data = camera_mgr.get_status()
            await ws_manager.broadcast(
                "telemetry",
                {
                    "system": sys_data,
                    "camera": cam_data,
                    "ws_clients": ws_manager.client_count,
                    "ai_status": ai_conn.get_public_status()["status"],
                    "eye_state": eye_ctrl.get_snapshot()["state"],
                },
            )

            cam_status_sig = f"{cam_data['status']}:{cam_data['error']}"
            if cam_status_sig != last_cam_status and last_cam_status != "":
                level = "error" if cam_data["status"] == "ERROR" else "info"
                await ws_manager.emit_log(
                    "CAMERA",
                    level,
                    cam_data["error"] or f"Camera status changed to {cam_data['status']}",
                )
            last_cam_status = cam_status_sig
            last_cam_seq = cam_data["frame_seq"]
            _ = last_cam_seq

            if esp32_bridge.get_snapshot()["configured"]:
                esp_snap = await esp32_bridge.poll()
                await ws_manager.broadcast("esp32_update", esp_snap)
        except asyncio.CancelledError:
            break
        except Exception as exc:
            try:
                await ws_manager.emit_log("BACKEND", "error", f"Telemetry loop error: {exc}")
            except Exception:
                pass


@asynccontextmanager
async def lifespan(_app: FastAPI):
    global _telemetry_task
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    await ws_manager.emit_log("BACKEND", "info", "POLYTECH LABS / EYE CONTROL backend online")
    if not camera_mgr.is_opencv_available:
        await ws_manager.emit_log(
            "CAMERA",
            "warn",
            "OpenCV (cv2) not installed — camera streaming disabled until requirements are installed",
        )
    _telemetry_task = asyncio.create_task(_telemetry_loop())
    try:
        yield
    finally:
        if _telemetry_task is not None:
            _telemetry_task.cancel()
            try:
                await _telemetry_task
            except asyncio.CancelledError:
                pass
        camera_mgr.stop()


app = FastAPI(title="POLYTECH LABS / EYE CONTROL", version="1.0.0", lifespan=lifespan)


# --------------------------------------------------------------------------- #
# Request Models
# --------------------------------------------------------------------------- #
class EyeStateRequest(BaseModel):
    state: str
    reason: str = ""


class CameraStartRequest(BaseModel):
    device_index: int = 0
    width: int = 1280
    height: int = 720
    source_mode: str = "local"
    stream_url: str = ""


class AIConfigRequest(BaseModel):
    provider: Optional[str] = None
    model: Optional[str] = None
    base_url: Optional[str] = None
    api_key: Optional[str] = None
    clear_key: bool = False


class AIChatRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=8000)
    history: list[Dict[str, str]] = Field(default_factory=list)
    system_prompt: str = (
        "You are POLYTECH LABS EYE CONTROL, a concise, precise technical AI assistant "
        "operating inside an experimental laboratory desktop interface."
    )


class ESP32ConfigRequest(BaseModel):
    base_url: str = ""


class ESP32ServoRequest(BaseModel):
    id: int = Field(..., ge=1, le=2)
    angle: int = Field(..., ge=0, le=180)


class ESP32LimitsRequest(BaseModel):
    id: int = Field(..., ge=1, le=2)
    lo: int = Field(..., ge=0, le=180)
    hi: int = Field(..., ge=0, le=180)


class ESP32SlewRequest(BaseModel):
    id: int = Field(..., ge=1, le=2)
    dps: int = Field(..., ge=0, le=1000)


# --------------------------------------------------------------------------- #
# Health / State / Logs
# --------------------------------------------------------------------------- #
@app.get("/api/health")
async def api_health() -> Dict[str, Any]:
    return {
        "ok": True,
        "service": "POLYTECH LABS / EYE CONTROL",
        "uptime_s": sys_mon.uptime_seconds,
        "ws_clients": ws_manager.client_count,
    }


@app.get("/api/state")
async def api_state() -> Dict[str, Any]:
    return _build_full_state()


@app.get("/api/system")
async def api_system() -> Dict[str, Any]:
    return {
        "system": sys_mon.collect(),
        "ws_clients": ws_manager.client_count,
        "camera": camera_mgr.get_status(),
        "ai": ai_conn.get_public_status()["status"],
        "eye": eye_ctrl.get_snapshot()["state"],
    }


@app.get("/api/logs")
async def api_logs(limit: int = 200) -> Dict[str, Any]:
    return {"logs": ws_manager.get_log_history(limit=limit)}


@app.delete("/api/logs")
async def api_clear_logs() -> Dict[str, Any]:
    ws_manager.clear_logs()
    await ws_manager.broadcast("logs_cleared", {})
    return {"ok": True}


# --------------------------------------------------------------------------- #
# Eye endpoints
# --------------------------------------------------------------------------- #
@app.get("/api/eye")
async def api_eye_get() -> Dict[str, Any]:
    return eye_ctrl.get_snapshot()


@app.post("/api/eye/state")
async def api_eye_state(body: EyeStateRequest) -> Dict[str, Any]:
    try:
        snapshot = eye_ctrl.set_state(body.state, body.reason)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    await ws_manager.broadcast("eye_state", snapshot)
    await ws_manager.emit_log("EYE", "info", f"State -> {snapshot['state'].upper()} ({snapshot['reason']})")
    return snapshot


@app.put("/api/eye/settings")
async def api_eye_settings_update(patch: Dict[str, Any]) -> Dict[str, Any]:
    settings = eye_ctrl.update_settings(patch)
    await ws_manager.broadcast("eye_settings", settings)
    await ws_manager.emit_log("EYE", "info", "Eye parameters saved")
    return settings


@app.post("/api/eye/settings/reset")
async def api_eye_settings_reset() -> Dict[str, Any]:
    settings = eye_ctrl.reset_settings()
    await ws_manager.broadcast("eye_settings", settings)
    await ws_manager.emit_log("EYE", "warn", "Eye parameters reset to defaults")
    return settings


# --------------------------------------------------------------------------- #
# Camera endpoints
# --------------------------------------------------------------------------- #
@app.get("/api/camera/devices")
async def api_camera_devices() -> Dict[str, Any]:
    devices = await asyncio.to_thread(camera_mgr.list_devices)
    return {"opencv": camera_mgr.is_opencv_available, "devices": devices}


@app.get("/api/camera/status")
async def api_camera_status() -> Dict[str, Any]:
    return camera_mgr.get_status()


@app.post("/api/camera/start")
async def api_camera_start(body: CameraStartRequest) -> Dict[str, Any]:
    status = await asyncio.to_thread(
        camera_mgr.start,
        body.device_index,
        body.width,
        body.height,
        body.source_mode,
        body.stream_url,
    )
    await ws_manager.broadcast("camera_status", status)
    if status["running"]:
        src_desc = status["stream_url"] if body.source_mode == "eye_stream" else f"device #{body.device_index}"
        await ws_manager.emit_log(
            "CAMERA",
            "info",
            f"Started {src_desc} at {status['resolution']} ({status['backend']})",
        )
    else:
        await ws_manager.emit_log("CAMERA", "error", status["error"] or "Failed to start camera")
    return status


@app.post("/api/camera/stop")
async def api_camera_stop() -> Dict[str, Any]:
    status = await asyncio.to_thread(camera_mgr.stop)
    await ws_manager.broadcast("camera_status", status)
    await ws_manager.emit_log("CAMERA", "info", "Camera stopped")
    return status


@app.get("/api/camera/stream")
async def api_camera_stream():
    status = camera_mgr.get_status()
    if not status["running"]:
        raise HTTPException(status_code=409, detail="Camera is not running")
    return StreamingResponse(
        camera_mgr.mjpeg_stream(),
        media_type="multipart/x-mixed-replace; boundary=frame",
    )


# --------------------------------------------------------------------------- #
# AI endpoints
# --------------------------------------------------------------------------- #
@app.get("/api/ai/status")
async def api_ai_status() -> Dict[str, Any]:
    return ai_conn.get_public_status()


@app.put("/api/ai/config")
async def api_ai_config(body: AIConfigRequest) -> Dict[str, Any]:
    try:
        status = ai_conn.update_config(
            provider=body.provider,
            model=body.model,
            base_url=body.base_url,
            api_key=body.api_key,
            clear_key=body.clear_key,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    await ws_manager.broadcast("ai_status", status)
    await ws_manager.emit_log(
        "AI",
        "info",
        f"AI config updated: {status['provider_label']} / {status['model']} (key={'set' if status['has_key'] else 'none'})",
    )
    return status


@app.post("/api/ai/test")
async def api_ai_test() -> Dict[str, Any]:
    await ws_manager.emit_log("AI", "info", "Testing AI provider connection...")
    status = await ai_conn.test_connection()
    await ws_manager.broadcast("ai_status", status)
    if status["status"] == "CONNECTED":
        await ws_manager.emit_log(
            "AI",
            "info",
            f"Connected to {status['provider_label']} in {status['latency_ms']} ms",
        )
    else:
        await ws_manager.emit_log("AI", "error", f"Connection failed: {status['error']}")
    return status


@app.post("/api/ai/chat")
async def api_ai_chat(body: AIChatRequest) -> Dict[str, Any]:
    # Transition digital eye to PROCESSING while awaiting model response
    snap_proc = eye_ctrl.set_state("processing", "AI inference in progress")
    await ws_manager.broadcast("eye_state", snap_proc)
    try:
        result = await ai_conn.complete(
            prompt=body.message,
            system_prompt=body.system_prompt,
            history=body.history,
        )
        snap_active = eye_ctrl.set_state("active", "AI response delivered")
        await ws_manager.broadcast("eye_state", snap_active)
        await ws_manager.broadcast("ai_status", ai_conn.get_public_status())
        await ws_manager.emit_log("AI", "info", f"Chat reply ({result['model']}, {result['latency_ms']} ms)")
        return result
    except Exception as exc:
        snap_err = eye_ctrl.set_state("error", "AI request failed")
        await ws_manager.broadcast("eye_state", snap_err)
        await ws_manager.emit_log("AI", "error", f"Chat error: {exc}")
        raise HTTPException(status_code=502, detail=str(exc)) from exc


# --------------------------------------------------------------------------- #
# Optional ESP32 Hardware Bridge endpoints
# --------------------------------------------------------------------------- #
@app.get("/api/esp32/status")
async def api_esp32_status() -> Dict[str, Any]:
    return esp32_bridge.get_snapshot()


@app.put("/api/esp32/config")
async def api_esp32_config(body: ESP32ConfigRequest) -> Dict[str, Any]:
    snap = esp32_bridge.configure(body.base_url)
    await ws_manager.broadcast("esp32_update", snap)
    msg = f"ESP32 target set to {snap['base_url']}" if snap["base_url"] else "ESP32 bridge cleared"
    await ws_manager.emit_log("ESP32", "info", msg)
    return snap


@app.post("/api/esp32/poll")
async def api_esp32_poll() -> Dict[str, Any]:
    snap = await esp32_bridge.poll()
    await ws_manager.broadcast("esp32_update", snap)
    return snap


@app.post("/api/esp32/servo")
async def api_esp32_servo(body: ESP32ServoRequest) -> Dict[str, Any]:
    try:
        res = await esp32_bridge.send_servo_angle(body.id, body.angle)
        await ws_manager.emit_log("ESP32", "info", f"Servo {body.id} -> {body.angle}°")
        return res
    except Exception as exc:
        await ws_manager.emit_log("ESP32", "error", f"Servo command failed: {exc}")
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@app.post("/api/esp32/servo/home")
async def api_esp32_servo_home() -> Dict[str, Any]:
    try:
        res = await esp32_bridge.send_servo_home()
        await ws_manager.emit_log("ESP32", "info", "Servos homed to 90°")
        return res
    except Exception as exc:
        await ws_manager.emit_log("ESP32", "error", f"Servo home failed: {exc}")
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@app.post("/api/esp32/servo/limits")
async def api_esp32_servo_limits(body: ESP32LimitsRequest) -> Dict[str, Any]:
    try:
        return await esp32_bridge.send_servo_limits(body.id, body.lo, body.hi)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@app.post("/api/esp32/servo/slew")
async def api_esp32_servo_slew(body: ESP32SlewRequest) -> Dict[str, Any]:
    try:
        return await esp32_bridge.send_servo_slew(body.id, body.dps)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


# --------------------------------------------------------------------------- #
# WebSocket
# --------------------------------------------------------------------------- #
@app.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket) -> None:
    await ws_manager.connect(websocket)
    await ws_manager.emit_log(
        "WS",
        "info",
        f"Client connected (active: {ws_manager.client_count})",
    )
    try:
        await websocket.send_json(
            {
                "type": "init",
                "data": {
                    "state": _build_full_state(),
                    "logs": ws_manager.get_log_history(120),
                },
            }
        )
        while True:
            raw = await websocket.receive_text()
            try:
                msg = json.loads(raw)
            except json.JSONDecodeError:
                continue
            mtype = str(msg.get("type", ""))
            payload = msg.get("data") if isinstance(msg.get("data"), dict) else {}

            if mtype == "ping":
                await websocket.send_json({"type": "pong", "data": {"client_ts": payload.get("ts")}})
            elif mtype == "set_eye_state":
                try:
                    snap = eye_ctrl.set_state(str(payload.get("state", "idle")), str(payload.get("reason", "")))
                    await ws_manager.broadcast("eye_state", snap)
                    await ws_manager.emit_log("EYE", "info", f"State -> {snap['state'].upper()}")
                except ValueError as exc:
                    await websocket.send_json({"type": "error", "data": {"message": str(exc)}})
            elif mtype == "eye_target":
                try:
                    t = eye_ctrl.set_target(float(payload.get("x", 0.0)), float(payload.get("y", 0.0)))
                    await ws_manager.broadcast("eye_target", t)
                except (TypeError, ValueError):
                    pass
            elif mtype == "update_eye_settings":
                settings = eye_ctrl.update_settings(payload)
                await ws_manager.broadcast("eye_settings", settings)
            elif mtype == "client_log":
                await ws_manager.emit_log(
                    str(payload.get("source", "UI")),
                    str(payload.get("level", "info")),
                    str(payload.get("message", "")),
                )
    except WebSocketDisconnect:
        pass
    finally:
        await ws_manager.disconnect(websocket)
        await ws_manager.emit_log(
            "WS",
            "info",
            f"Client disconnected (active: {ws_manager.client_count})",
        )


# --------------------------------------------------------------------------- #
# Static Frontend
# --------------------------------------------------------------------------- #
if (FRONTEND_DIR / "css").exists():
    app.mount("/css", StaticFiles(directory=FRONTEND_DIR / "css"), name="css")
if (FRONTEND_DIR / "js").exists():
    app.mount("/js", StaticFiles(directory=FRONTEND_DIR / "js"), name="js")
if (FRONTEND_DIR / "assets").exists():
    app.mount("/assets", StaticFiles(directory=FRONTEND_DIR / "assets"), name="assets")


@app.get("/")
async def serve_index():
    index_path = FRONTEND_DIR / "index.html"
    if not index_path.exists():
        raise HTTPException(status_code=404, detail="frontend/index.html not found")
    return FileResponse(index_path)
