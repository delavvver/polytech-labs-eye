"""AI provider connection manager with safe secret handling.

Keys are stored on disk under data/ai_secrets.json (git-ignored / local only)
and are never returned in plaintext to the frontend.
"""

from __future__ import annotations

import json
import os
import time
from pathlib import Path
from typing import Any, Dict, List, Optional

try:
    import httpx
except ImportError:
    httpx = None


PROVIDERS: Dict[str, Dict[str, Any]] = {
    "openai": {
        "label": "OpenAI",
        "requires_key": True,
        "default_base_url": "https://api.openai.com/v1",
        "models": ["gpt-4o-mini", "gpt-4o", "gpt-4.1-mini", "gpt-4.1"],
    },
    "anthropic": {
        "label": "Anthropic",
        "requires_key": True,
        "default_base_url": "https://api.anthropic.com/v1",
        "models": ["claude-3-5-sonnet-latest", "claude-3-5-haiku-latest", "claude-3-7-sonnet-latest"],
    },
    "google": {
        "label": "Google Gemini",
        "requires_key": True,
        "default_base_url": "https://generativelanguage.googleapis.com/v1beta",
        "models": ["gemini-2.5-flash", "gemini-2.5-pro", "gemini-2.0-flash"],
    },
    "ollama": {
        "label": "Ollama (Local)",
        "requires_key": False,
        "default_base_url": "http://127.0.0.1:11434",
        "models": ["llama3.2", "qwen2.5", "mistral", "gemma3"],
    },
    "custom": {
        "label": "Custom OpenAI-Compatible",
        "requires_key": False,
        "default_base_url": "http://127.0.0.1:1234/v1",
        "models": ["default"],
    },
}


def _mask_key(key: str) -> str:
    if not key:
        return ""
    if len(key) <= 8:
        return "•" * len(key)
    return f"{key[:4]}{'•' * 8}{key[-4:]}"


class AIConnector:
    """Handles AI provider config, masked secret storage, and real connection checks."""

    def __init__(self, data_dir: Path) -> None:
        self._data_dir = data_dir
        self._config_path = data_dir / "ai_config.json"
        self._secrets_path = data_dir / "ai_secrets.json"

        self._config: Dict[str, Any] = {
            "provider": "openai",
            "model": "gpt-4o-mini",
            "base_url": "",
        }
        self._api_keys: Dict[str, str] = {}
        self._status: str = "DISCONNECTED"
        self._last_error: Optional[str] = None
        self._last_check_ts: Optional[int] = None
        self._latency_ms: Optional[int] = None
        self._available_models: List[str] = []

        self._load()

    def _load(self) -> None:
        if self._config_path.exists():
            try:
                raw = json.loads(self._config_path.read_text(encoding="utf-8"))
                if isinstance(raw, dict):
                    provider = str(raw.get("provider", "openai")).lower()
                    if provider in PROVIDERS:
                        self._config["provider"] = provider
                    if raw.get("model"):
                        self._config["model"] = str(raw["model"])
                    self._config["base_url"] = str(raw.get("base_url", "") or "").strip()
            except Exception:
                pass

        if self._secrets_path.exists():
            try:
                raw_sec = json.loads(self._secrets_path.read_text(encoding="utf-8"))
                if isinstance(raw_sec, dict):
                    for k, v in raw_sec.items():
                        if isinstance(k, str) and isinstance(v, str) and v.strip():
                            self._api_keys[k.lower()] = v.strip()
            except Exception:
                pass

    def _save_config(self) -> None:
        self._data_dir.mkdir(parents=True, exist_ok=True)
        self._config_path.write_text(
            json.dumps(self._config, indent=2, ensure_ascii=False),
            encoding="utf-8",
        )

    def _save_secrets(self) -> None:
        self._data_dir.mkdir(parents=True, exist_ok=True)
        self._secrets_path.write_text(
            json.dumps(self._api_keys, indent=2, ensure_ascii=False),
            encoding="utf-8",
        )
        try:
            os.chmod(self._secrets_path, 0o600)
        except Exception:
            pass

    def _get_effective_key(self, provider: str) -> str:
        stored = self._api_keys.get(provider, "")
        if stored:
            return stored
        env_map = {
            "openai": "OPENAI_API_KEY",
            "anthropic": "ANTHROPIC_API_KEY",
            "google": "GEMINI_API_KEY",
        }
        env_name = env_map.get(provider)
        return os.environ.get(env_name, "").strip() if env_name else ""

    def _get_effective_base_url(self, provider: str) -> str:
        custom = self._config.get("base_url", "").strip()
        if custom:
            return custom.rstrip("/")
        return PROVIDERS[provider]["default_base_url"].rstrip("/")

    def get_public_status(self) -> Dict[str, Any]:
        provider = self._config["provider"]
        key = self._get_effective_key(provider)
        return {
            "provider": provider,
            "provider_label": PROVIDERS[provider]["label"],
            "model": self._config["model"],
            "base_url": self._config["base_url"],
            "effective_base_url": self._get_effective_base_url(provider),
            "requires_key": PROVIDERS[provider]["requires_key"],
            "has_key": bool(key),
            "key_masked": _mask_key(key) if key else "",
            "status": self._status,
            "error": self._last_error,
            "last_check_ts": self._last_check_ts,
            "latency_ms": self._latency_ms,
            "available_models": self._available_models,
            "providers": {
                k: {
                    "label": v["label"],
                    "requires_key": v["requires_key"],
                    "default_base_url": v["default_base_url"],
                    "models": v["models"],
                }
                for k, v in PROVIDERS.items()
            },
        }

    def update_config(
        self,
        provider: Optional[str] = None,
        model: Optional[str] = None,
        base_url: Optional[str] = None,
        api_key: Optional[str] = None,
        clear_key: bool = False,
    ) -> Dict[str, Any]:
        if provider is not None:
            p = provider.strip().lower()
            if p not in PROVIDERS:
                raise ValueError(f"Unknown provider: {provider}")
            self._config["provider"] = p

        active_provider = self._config["provider"]
        if model is not None and model.strip():
            self._config["model"] = model.strip()
        if base_url is not None:
            self._config["base_url"] = base_url.strip()

        if clear_key:
            self._api_keys.pop(active_provider, None)
            self._save_secrets()
        elif api_key is not None and api_key.strip():
            self._api_keys[active_provider] = api_key.strip()
            self._save_secrets()

        self._save_config()
        self._status = "CONFIGURED" if (
            not PROVIDERS[active_provider]["requires_key"]
            or bool(self._get_effective_key(active_provider))
        ) else "DISCONNECTED"
        self._last_error = None
        return self.get_public_status()

    async def test_connection(self) -> Dict[str, Any]:
        if httpx is None:
            self._status = "ERROR"
            self._last_error = "httpx is not installed in the backend environment"
            self._last_check_ts = round(time.time() * 1000)
            return self.get_public_status()

        provider = self._config["provider"]
        key = self._get_effective_key(provider)
        base_url = self._get_effective_base_url(provider)

        if PROVIDERS[provider]["requires_key"] and not key:
            self._status = "ERROR"
            self._last_error = f"API key is required for {PROVIDERS[provider]['label']}"
            self._latency_ms = None
            self._last_check_ts = round(time.time() * 1000)
            return self.get_public_status()

        t0 = time.monotonic()
        try:
            async with httpx.AsyncClient(timeout=8.0) as client:
                if provider in ("openai", "custom"):
                    headers = {"Authorization": f"Bearer {key}"} if key else {}
                    resp = await client.get(f"{base_url}/models", headers=headers)
                    if resp.status_code >= 400:
                        raise RuntimeError(f"HTTP {resp.status_code}: {resp.text[:220]}")
                    payload = resp.json()
                    models = [m.get("id") for m in payload.get("data", []) if isinstance(m, dict) and m.get("id")]
                    self._available_models = models[:40]
                elif provider == "anthropic":
                    headers = {
                        "x-api-key": key,
                        "anthropic-version": "2023-06-01",
                    }
                    resp = await client.get(f"{base_url}/models", headers=headers)
                    if resp.status_code >= 400:
                        raise RuntimeError(f"HTTP {resp.status_code}: {resp.text[:220]}")
                    payload = resp.json()
                    models = [m.get("id") for m in payload.get("data", []) if isinstance(m, dict) and m.get("id")]
                    self._available_models = models[:40]
                elif provider == "google":
                    resp = await client.get(f"{base_url}/models", params={"key": key})
                    if resp.status_code >= 400:
                        raise RuntimeError(f"HTTP {resp.status_code}: {resp.text[:220]}")
                    payload = resp.json()
                    models = [
                        str(m.get("name", "")).replace("models/", "")
                        for m in payload.get("models", [])
                        if isinstance(m, dict) and m.get("name")
                    ]
                    self._available_models = models[:40]
                elif provider == "ollama":
                    resp = await client.get(f"{base_url}/api/tags")
                    if resp.status_code >= 400:
                        raise RuntimeError(f"HTTP {resp.status_code}: {resp.text[:220]}")
                    payload = resp.json()
                    models = [m.get("name") for m in payload.get("models", []) if isinstance(m, dict) and m.get("name")]
                    self._available_models = models[:40]

            self._latency_ms = round((time.monotonic() - t0) * 1000)
            self._status = "CONNECTED"
            self._last_error = None
        except Exception as exc:
            self._latency_ms = round((time.monotonic() - t0) * 1000)
            self._status = "ERROR"
            self._last_error = str(exc)

        self._last_check_ts = round(time.time() * 1000)
        return self.get_public_status()

    async def complete(
        self,
        prompt: str,
        system_prompt: str = "",
        history: Optional[List[Dict[str, str]]] = None,
    ) -> Dict[str, Any]:
        """Real chat completion across all configured AI providers."""
        provider = self._config["provider"]
        key = self._get_effective_key(provider)
        base_url = self._get_effective_base_url(provider)
        model = self._config["model"]

        if httpx is None:
            raise RuntimeError("httpx is not installed")
        if PROVIDERS[provider]["requires_key"] and not key:
            raise RuntimeError(f"API key not configured for {PROVIDERS[provider]['label']}")

        clean_history: List[Dict[str, str]] = []
        if history:
            for item in history[-16:]:
                role = str(item.get("role", "")).strip().lower()
                content = str(item.get("content", "")).strip()
                if role in ("user", "assistant") and content:
                    clean_history.append({"role": role, "content": content})

        messages: List[Dict[str, str]] = []
        if system_prompt:
            messages.append({"role": "system", "content": system_prompt})
        messages.extend(clean_history)
        messages.append({"role": "user", "content": prompt})

        t0 = time.monotonic()
        async with httpx.AsyncClient(timeout=45.0) as client:
            if provider in ("openai", "custom"):
                headers = {"Content-Type": "application/json"}
                if key:
                    headers["Authorization"] = f"Bearer {key}"
                resp = await client.post(
                    f"{base_url}/chat/completions",
                    headers=headers,
                    json={"model": model, "messages": messages},
                )
                if resp.status_code >= 400:
                    raise RuntimeError(f"HTTP {resp.status_code}: {resp.text[:300]}")
                data = resp.json()
                text = data["choices"][0]["message"]["content"]
            elif provider == "anthropic":
                anth_msgs = [m for m in messages if m["role"] != "system"]
                body: Dict[str, Any] = {
                    "model": model,
                    "max_tokens": 1024,
                    "messages": anth_msgs,
                }
                if system_prompt:
                    body["system"] = system_prompt
                resp = await client.post(
                    f"{base_url}/messages",
                    headers={
                        "x-api-key": key,
                        "anthropic-version": "2023-06-01",
                        "content-type": "application/json",
                    },
                    json=body,
                )
                if resp.status_code >= 400:
                    raise RuntimeError(f"HTTP {resp.status_code}: {resp.text[:300]}")
                data = resp.json()
                blocks = data.get("content", [])
                text = "\n".join(b.get("text", "") for b in blocks if b.get("type") == "text")
            elif provider == "google":
                contents = []
                for m in messages:
                    if m["role"] == "system":
                        continue
                    contents.append(
                        {
                            "role": "model" if m["role"] == "assistant" else "user",
                            "parts": [{"text": m["content"]}],
                        }
                    )
                body = {"contents": contents}
                if system_prompt:
                    body["systemInstruction"] = {"parts": [{"text": system_prompt}]}
                resp = await client.post(
                    f"{base_url}/models/{model}:generateContent",
                    params={"key": key},
                    json=body,
                )
                if resp.status_code >= 400:
                    raise RuntimeError(f"HTTP {resp.status_code}: {resp.text[:300]}")
                data = resp.json()
                candidates = data.get("candidates", [])
                parts = candidates[0].get("content", {}).get("parts", []) if candidates else []
                text = "\n".join(p.get("text", "") for p in parts if "text" in p)
            elif provider == "ollama":
                resp = await client.post(
                    f"{base_url}/api/chat",
                    json={"model": model, "messages": messages, "stream": False},
                )
                if resp.status_code >= 400:
                    raise RuntimeError(f"HTTP {resp.status_code}: {resp.text[:300]}")
                data = resp.json()
                text = data["message"]["content"]
            else:
                raise NotImplementedError(f"Chat completion adapter for '{provider}' is not enabled yet.")

        latency_ms = round((time.monotonic() - t0) * 1000)
        self._status = "CONNECTED"
        self._latency_ms = latency_ms
        self._last_error = None
        return {
            "provider": provider,
            "model": model,
            "text": text,
            "latency_ms": latency_ms,
        }
