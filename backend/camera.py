"""OpenCV camera capture manager with thread-safe MJPEG streaming."""

from __future__ import annotations

import platform
import threading
import time
from typing import Any, Dict, List, Optional, Tuple

try:
    import cv2  # type: ignore
except ImportError:
    cv2 = None


SUPPORTED_RESOLUTIONS: List[Tuple[int, int]] = [
    (640, 480),
    (800, 600),
    (1280, 720),
    (1920, 1080),
]


class CameraManager:
    """Manages local video capture devices via OpenCV."""

    def __init__(self) -> None:
        self._lock = threading.RLock()
        self._cap = None
        self._thread: Optional[threading.Thread] = None
        self._stop_event = threading.Event()
        self._latest_jpeg: Optional[bytes] = None
        self._frame_seq = 0

        self._running = False
        self._status = "STOPPED"
        self._error: Optional[str] = None
        self._device_index = 0
        self._source_mode = "local"  # "local" | "eye_stream"
        self._stream_url = ""
        self._requested_width = 1280
        self._requested_height = 720
        self._actual_width = 0
        self._actual_height = 0
        self._fps = 0.0
        self._backend_name = "NONE"

    @property
    def is_opencv_available(self) -> bool:
        return cv2 is not None

    def _open_capture(self, index: int):
        if cv2 is None:
            return None
        if platform.system() == "Windows":
            cap = cv2.VideoCapture(index, cv2.CAP_DSHOW)
            if cap is not None and cap.isOpened():
                return cap
            if cap is not None:
                cap.release()
        return cv2.VideoCapture(index)

    def list_devices(self, max_probe: int = 6) -> List[Dict[str, Any]]:
        if cv2 is None:
            return []
        devices: List[Dict[str, Any]] = []
        with self._lock:
            current_index = self._device_index if self._running else None
        for idx in range(max_probe):
            if current_index is not None and idx == current_index:
                devices.append(
                    {
                        "index": idx,
                        "name": f"Camera {idx} (active)",
                        "available": True,
                        "active": True,
                    }
                )
                continue
            cap = None
            try:
                cap = self._open_capture(idx)
                if cap is not None and cap.isOpened():
                    w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH) or 0)
                    h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT) or 0)
                    devices.append(
                        {
                            "index": idx,
                            "name": f"Camera {idx}" + (f" ({w}x{h})" if w and h else ""),
                            "available": True,
                            "active": False,
                            "width": w,
                            "height": h,
                        }
                    )
            except Exception:
                pass
            finally:
                if cap is not None:
                    cap.release()
        return devices

    def get_status(self) -> Dict[str, Any]:
        with self._lock:
            return {
                "opencv": cv2 is not None,
                "running": self._running,
                "status": self._status,
                "error": self._error,
                "device_index": self._device_index,
                "source_mode": self._source_mode,
                "stream_url": self._stream_url,
                "cv_face_scan": "STANDBY (planned)",
                "width": self._actual_width or self._requested_width,
                "height": self._actual_height or self._requested_height,
                "resolution": (
                    f"{self._actual_width}x{self._actual_height}"
                    if self._actual_width and self._actual_height
                    else f"{self._requested_width}x{self._requested_height}"
                ),
                "fps": round(self._fps, 1),
                "frame_seq": self._frame_seq,
                "backend": self._backend_name,
                "connection": "ONLINE" if self._running else ("ERROR" if self._error else "OFFLINE"),
                "resolutions": [f"{w}x{h}" for w, h in SUPPORTED_RESOLUTIONS],
            }

    def start(
        self,
        device_index: int = 0,
        width: int = 1280,
        height: int = 720,
        source_mode: str = "local",
        stream_url: str = "",
    ) -> Dict[str, Any]:
        if cv2 is None:
            with self._lock:
                self._running = False
                self._status = "NO_OPENCV"
                self._error = "opencv-python is not installed in the backend environment"
            return self.get_status()

        self.stop()

        mode = "eye_stream" if source_mode == "eye_stream" else "local"
        cleaned_url = (stream_url or "").strip()

        with self._lock:
            self._source_mode = mode
            self._stream_url = cleaned_url
            self._device_index = int(device_index)
            self._requested_width = int(width)
            self._requested_height = int(height)
            self._status = "CONNECTING"
            self._error = None

        if mode == "eye_stream":
            if not cleaned_url:
                with self._lock:
                    self._running = False
                    self._status = "ERROR"
                    self._error = "Eye camera stream URL is empty"
                return self.get_status()
            cap = cv2.VideoCapture(cleaned_url)
        else:
            cap = self._open_capture(device_index)

        if cap is None or not cap.isOpened():
            if cap is not None:
                cap.release()
            with self._lock:
                self._running = False
                self._status = "ERROR"
                self._error = (
                    f"Unable to open eye camera stream: {cleaned_url}"
                    if mode == "eye_stream"
                    else f"Unable to open camera device #{device_index}"
                )
                self._actual_width = 0
                self._actual_height = 0
                self._fps = 0.0
                self._backend_name = "NONE"
            return self.get_status()

        try:
            cap.set(cv2.CAP_PROP_FRAME_WIDTH, width)
            cap.set(cv2.CAP_PROP_FRAME_HEIGHT, height)
            cap.set(cv2.CAP_PROP_BUFFERSIZE, 1)
        except Exception:
            pass

        actual_w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH) or 0)
        actual_h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT) or 0)
        try:
            backend = cap.getBackendName()
        except Exception:
            backend = "OPENCV"

        with self._lock:
            self._cap = cap
            self._actual_width = actual_w
            self._actual_height = actual_h
            self._backend_name = backend
            self._running = True
            self._status = "STREAMING"
            self._error = None
            self._fps = 0.0
            self._stop_event.clear()

        self._thread = threading.Thread(target=self._capture_loop, name="polytech-camera", daemon=True)
        self._thread.start()
        return self.get_status()

    def stop(self) -> Dict[str, Any]:
        self._stop_event.set()
        thread = self._thread
        if thread is not None and thread.is_alive():
            thread.join(timeout=2.0)
        self._thread = None

        with self._lock:
            if self._cap is not None:
                try:
                    self._cap.release()
                except Exception:
                    pass
                self._cap = None
            self._running = False
            self._status = "STOPPED"
            self._fps = 0.0
            self._latest_jpeg = None
            self._backend_name = "NONE"
        return self.get_status()

    def _capture_loop(self) -> None:
        frame_count = 0
        window_start = time.monotonic()
        consecutive_failures = 0

        while not self._stop_event.is_set():
            with self._lock:
                cap = self._cap
            if cap is None:
                break

            ok, frame = cap.read()
            if not ok or frame is None:
                consecutive_failures += 1
                if consecutive_failures >= 25:
                    with self._lock:
                        self._status = "ERROR"
                        self._error = "Camera frame read failed repeatedly (device disconnected?)"
                        self._running = False
                    break
                time.sleep(0.03)
                continue

            consecutive_failures = 0
            try:
                encoded_ok, buf = cv2.imencode(".jpg", frame, [int(cv2.IMWRITE_JPEG_QUALITY), 82])
            except Exception as exc:
                with self._lock:
                    self._error = f"JPEG encoding error: {exc}"
                time.sleep(0.05)
                continue

            if encoded_ok:
                frame_count += 1
                now = time.monotonic()
                elapsed = now - window_start
                with self._lock:
                    self._latest_jpeg = buf.tobytes()
                    self._frame_seq += 1
                    self._actual_height, self._actual_width = frame.shape[:2]
                    if elapsed >= 0.5:
                        self._fps = frame_count / elapsed
                        frame_count = 0
                        window_start = now
            else:
                time.sleep(0.01)

        with self._lock:
            if self._cap is not None:
                try:
                    self._cap.release()
                except Exception:
                    pass
                self._cap = None
            if self._status != "ERROR":
                self._status = "STOPPED"
            self._running = False
            self._fps = 0.0

    def get_latest_frame(self) -> Tuple[Optional[bytes], int]:
        with self._lock:
            return self._latest_jpeg, self._frame_seq

    def mjpeg_stream(self):
        last_seq = -1
        while True:
            with self._lock:
                running = self._running
            if not running:
                break
            jpeg, seq = self.get_latest_frame()
            if jpeg is not None and seq != last_seq:
                last_seq = seq
                yield (
                    b"--frame\r\n"
                    b"Content-Type: image/jpeg\r\n"
                    b"Content-Length: " + str(len(jpeg)).encode("ascii") + b"\r\n\r\n"
                    + jpeg
                    + b"\r\n"
                )
            else:
                time.sleep(0.025)
