import time
import uuid

import httpx

from .config import get_settings
from .store import now_iso


class PlatformError(RuntimeError):
    pass


class PlatformClient:
    def __init__(self, settings: dict | None = None):
        self.settings = settings or get_settings()
        self.base_url = self.settings["base_url"]
        self.api_key = self.settings["api_key"]
        self.model = self.settings["model"]
        self.mock = self.settings["mock"]
        self.timeout = self.settings["timeout"]

    @property
    def key_configured(self) -> bool:
        return bool(self.api_key)

    @property
    def mode(self) -> str:
        if self.mock:
            return "mock"
        return "platform" if self.key_configured else "local"

    def status(self) -> dict:
        return {
            "base_url": self.base_url,
            "model": self.model,
            "key_configured": self.key_configured,
            "mock": self.mock,
            "mode": self.mode,
            "prompt_version": self.settings["prompt_version"],
            "review_max_tokens": self.settings.get("review_max_tokens", 4096),
        }

    def _headers(self) -> dict:
        return {"Authorization": f"Bearer {self.api_key}", "Content-Type": "application/json"}

    async def list_models(self) -> list[dict]:
        if self.mock:
            return [{"id": self.model, "source": "mock"}]
        if not self.key_configured:
            raise PlatformError("OPENCSG_API_KEY 未配置，无法查询平台模型")
        try:
            async with httpx.AsyncClient(timeout=self.timeout) as client:
                resp = await client.get(f"{self.base_url}/models", headers=self._headers())
                resp.raise_for_status()
                data = resp.json()
        except Exception as exc:  # noqa: BLE001
            raise PlatformError(f"查询平台模型失败：{type(exc).__name__}: {str(exc)[:200]}") from exc
        return [{"id": m.get("id"), "owned_by": m.get("owned_by", "")} for m in data.get("data", [])]

    async def chat(
        self,
        messages: list[dict],
        purpose: str = "chat",
        max_tokens: int = 1600,
        temperature: float = 0.0,
        project_id: str | None = None,
        db=None,
    ) -> dict:
        started = time.perf_counter()
        run_id = f"run-{uuid.uuid4().hex[:10]}"
        if self.mock:
            content = "OK" if purpose == "smoke" else '{"checks": [], "conflicts": []}'
            result = {
                "content": content,
                "request_id": f"mock-{uuid.uuid4().hex[:8]}",
                "model": f"mock/{self.model}",
                "usage": {"prompt_tokens": 0, "completion_tokens": 0, "total_tokens": 0},
                "latency_ms": int((time.perf_counter() - started) * 1000),
                "status": "ok",
                "finish_reason": "stop",
                "reasoning_tokens": 0,
            }
            if db is not None:
                db.add_model_run(
                    {
                        "id": run_id,
                        "project_id": project_id,
                        "created_at": now_iso(),
                        "model": result["model"],
                        "purpose": purpose,
                        "status": "ok",
                        "request_id": result["request_id"],
                        "prompt_tokens": 0,
                        "completion_tokens": 0,
                        "total_tokens": 0,
                        "latency_ms": result["latency_ms"],
                        "cost": None,
                        "mode": "mock",
                        "error": None,
                    }
                )
            return result
        if not self.key_configured:
            raise PlatformError("OPENCSG_API_KEY 未配置")

        payload = {
            "model": self.model,
            "messages": messages,
            "temperature": temperature,
            "max_tokens": max_tokens,
        }
        try:
            async with httpx.AsyncClient(timeout=self.timeout) as client:
                resp = await client.post(f"{self.base_url}/chat/completions", headers=self._headers(), json=payload)
                latency_ms = int((time.perf_counter() - started) * 1000)
                if resp.status_code >= 400:
                    body = resp.text[:400]
                    raise PlatformError(f"平台返回 {resp.status_code}：{body}")
                data = resp.json()
            choice = (data.get("choices") or [{}])[0]
            message = choice.get("message") or {}
            content = message.get("content") or ""
            finish_reason = choice.get("finish_reason")
            usage = data.get("usage") or {}
            completion_details = usage.get("completion_tokens_details") or {}
            prompt_details = usage.get("prompt_tokens_details") or {}
            reasoning_tokens = int(completion_details.get("reasoning_tokens") or 0)
            result = {
                "content": content,
                "request_id": data.get("id") or f"local-{uuid.uuid4().hex[:8]}",
                "model": data.get("model") or self.model,
                "usage": {
                    "prompt_tokens": int(usage.get("prompt_tokens") or 0),
                    "completion_tokens": int(usage.get("completion_tokens") or 0),
                    "total_tokens": int(usage.get("total_tokens") or 0),
                    "cached_tokens": int(prompt_details.get("cached_tokens") or 0),
                    "reasoning_tokens": reasoning_tokens,
                },
                "latency_ms": latency_ms,
                "status": "ok",
                "finish_reason": finish_reason,
                "reasoning_chars": len(message.get("reasoning_content") or ""),
                "max_tokens": max_tokens,
            }
            if db is not None:
                db.add_model_run(
                    {
                        "id": run_id,
                        "project_id": project_id,
                        "created_at": now_iso(),
                        "model": result["model"],
                        "purpose": purpose,
                        "status": "ok",
                        "request_id": result["request_id"],
                        "prompt_tokens": result["usage"]["prompt_tokens"],
                        "completion_tokens": result["usage"]["completion_tokens"],
                        "total_tokens": result["usage"]["total_tokens"],
                        "latency_ms": latency_ms,
                        "cost": None,
                        "mode": "platform",
                        "error": None,
                    }
                )
            return result
        except Exception as exc:  # noqa: BLE001
            latency_ms = int((time.perf_counter() - started) * 1000)
            err = str(exc)[:400]
            if db is not None:
                db.add_model_run(
                    {
                        "id": run_id,
                        "project_id": project_id,
                        "created_at": now_iso(),
                        "model": self.model,
                        "purpose": purpose,
                        "status": "error",
                        "request_id": None,
                        "prompt_tokens": 0,
                        "completion_tokens": 0,
                        "total_tokens": 0,
                        "latency_ms": latency_ms,
                        "cost": None,
                        "mode": "platform",
                        "error": err,
                    }
                )
            if isinstance(exc, PlatformError):
                raise
            raise PlatformError(f"平台调用失败：{type(exc).__name__}: {err}") from exc