"""Small async client for the local Ollama API (https://github.com/ollama/ollama/blob/main/docs/api.md)."""

from __future__ import annotations

import json
import logging
import re
from collections.abc import AsyncIterator
from typing import Any

import httpx

from app.core.config import get_settings
from app.core.errors import AppError, ModelMissingError, OllamaUnavailableError

log = logging.getLogger("ollama")

VISION_FAMILIES = {"clip", "mllama", "qwen25vl", "qwen2vl", "gemma3", "moondream", "llava"}
VISION_NAME_HINTS = ("llava", "vision", "moondream", "bakllava", "minicpm-v", "qwen2.5vl", "qwen2-vl", "qwen3-vl", "granite3.2-vision", "gemma3")
EMBED_NAME_HINTS = ("embed", "bge-", "minilm", "e5-")
EMBED_FAMILIES = {"bert", "nomic-bert"}

_client: httpx.AsyncClient | None = None
_show_cache: dict[str, dict] = {}


def _timeout(read: float | None = None) -> httpx.Timeout:
    s = get_settings()
    return httpx.Timeout(connect=s.ollama_connect_timeout, read=read or s.ollama_read_timeout, write=30.0, pool=10.0)


def client() -> httpx.AsyncClient:
    global _client
    if _client is None or _client.is_closed:
        # trust_env=False: never route local Ollama traffic through a system proxy
        _client = httpx.AsyncClient(timeout=_timeout(), trust_env=False)
    return _client


async def close_client() -> None:
    global _client
    if _client is not None:
        await _client.aclose()
        _client = None


def _error_from_response(status: int, body: str, model: str | None) -> AppError:
    try:
        message = json.loads(body).get("error", body)
    except Exception:
        message = body or f"Ollama returned HTTP {status}"
    if model and (status == 404 or re.search(r"model .*not found|pull the model|try pulling", str(message), re.I)):
        return ModelMissingError(model)
    if re.search(r"does not support (chat|generate|images|vision)", str(message), re.I):
        return AppError(str(message), code="model_unsupported", status_code=409)
    if re.search(r"(requires more system memory|out of memory|not enough memory)", str(message), re.I):
        return AppError(
            f"Ollama could not load the model because there is not enough free memory. Close other programs or choose a smaller model. ({message})",
            code="out_of_memory",
            status_code=507,
        )
    return AppError(f"Ollama error: {message}", code="ollama_error", status_code=502)


async def _request(method: str, base_url: str, path: str, *, json_body: Any = None, read_timeout: float | None = None, model: str | None = None) -> Any:
    url = f"{base_url}{path}"
    try:
        resp = await client().request(method, url, json=json_body, timeout=_timeout(read_timeout))
    except (httpx.ConnectError, httpx.ConnectTimeout) as exc:
        raise OllamaUnavailableError(base_url) from exc
    except httpx.ReadTimeout as exc:
        raise AppError("Ollama took too long to answer. The model may still be loading; try again.", code="ollama_timeout", status_code=504) from exc
    if resp.status_code >= 400:
        raise _error_from_response(resp.status_code, resp.text, model)
    return resp.json() if resp.content else {}


async def version(base_url: str) -> str:
    data = await _request("GET", base_url, "/api/version", read_timeout=5)
    return data.get("version", "unknown")


async def list_models(base_url: str) -> list[dict]:
    data = await _request("GET", base_url, "/api/tags", read_timeout=10)
    return data.get("models", []) or []


async def show(base_url: str, name: str) -> dict:
    cached = _show_cache.get(name)
    if cached is not None:
        return cached
    try:
        data = await _request("POST", base_url, "/api/show", json_body={"model": name}, read_timeout=15, model=name)
    except AppError:
        data = {}
    # Drop the large fields; we only need capabilities and details
    slim = {"capabilities": data.get("capabilities") or [], "details": data.get("details") or {}}
    _show_cache[name] = slim
    return slim


def clear_show_cache() -> None:
    _show_cache.clear()


def detect_capabilities(name: str, details: dict, capabilities: list[str]) -> dict:
    lname = name.lower()
    families = {str(f).lower() for f in (details.get("families") or [])}
    family = str(details.get("family") or "").lower()
    if family:
        families.add(family)

    if capabilities:
        vision = "vision" in capabilities
        embedding = "embedding" in capabilities
    else:  # older Ollama: guess from family and name
        vision = bool(families & VISION_FAMILIES) or any(h in lname for h in VISION_NAME_HINTS)
        embedding = bool(families & EMBED_FAMILIES) or any(h in lname for h in EMBED_NAME_HINTS)
    chat = not embedding
    coding = "coder" in lname or "code" in lname or "starcoder" in lname or "deepseek-coder" in lname
    return {"chat": chat, "vision": vision, "embedding": embedding, "coding": coding}


def _options(temperature: float | None, max_tokens: int | None, context_length: int | None) -> dict:
    opts: dict[str, Any] = {}
    if temperature is not None:
        opts["temperature"] = temperature
    if max_tokens is not None:
        opts["num_predict"] = max_tokens
    if context_length is not None:
        opts["num_ctx"] = context_length
    return opts


async def chat_stream(
    base_url: str,
    model: str,
    messages: list[dict],
    *,
    temperature: float | None = None,
    max_tokens: int | None = None,
    context_length: int | None = None,
    keep_alive: str | None = None,
) -> AsyncIterator[dict]:
    """Yield Ollama stream chunks: {"message": {"content": "..."}, "done": bool, ...}."""
    body: dict[str, Any] = {
        "model": model,
        "messages": messages,
        "stream": True,
        "options": _options(temperature, max_tokens, context_length),
    }
    if keep_alive:
        body["keep_alive"] = keep_alive
    url = f"{base_url}/api/chat"
    try:
        async with client().stream("POST", url, json=body, timeout=_timeout()) as resp:
            if resp.status_code >= 400:
                text = (await resp.aread()).decode("utf-8", "replace")
                raise _error_from_response(resp.status_code, text, model)
            async for line in resp.aiter_lines():
                if not line.strip():
                    continue
                try:
                    chunk = json.loads(line)
                except json.JSONDecodeError:
                    continue
                if chunk.get("error"):
                    raise _error_from_response(500, json.dumps(chunk), model)
                yield chunk
                if chunk.get("done"):
                    return
    except (httpx.ConnectError, httpx.ConnectTimeout) as exc:
        raise OllamaUnavailableError(base_url) from exc
    except httpx.ReadTimeout as exc:
        raise AppError("Ollama stopped answering (timeout). Try a shorter question or a smaller model.", code="ollama_timeout", status_code=504) from exc


async def chat(base_url: str, model: str, messages: list[dict], **kwargs: Any) -> str:
    parts: list[str] = []
    async for chunk in chat_stream(base_url, model, messages, **kwargs):
        parts.append((chunk.get("message") or {}).get("content", ""))
    return "".join(parts)


async def embed(base_url: str, model: str, inputs: list[str]) -> list[list[float]]:
    if not inputs:
        return []
    try:
        data = await _request("POST", base_url, "/api/embed", json_body={"model": model, "input": inputs}, read_timeout=300, model=model)
        vectors = data.get("embeddings")
        if vectors:
            return vectors
    except AppError as exc:
        if exc.code != "ollama_error":
            raise
    # Older Ollama versions only have /api/embeddings (one text per call)
    out = []
    for text in inputs:
        data = await _request("POST", base_url, "/api/embeddings", json_body={"model": model, "prompt": text}, read_timeout=120, model=model)
        out.append(data.get("embedding") or [])
    return out


async def pull_stream(base_url: str, name: str) -> AsyncIterator[dict]:
    url = f"{base_url}/api/pull"
    try:
        async with client().stream("POST", url, json={"model": name, "stream": True}, timeout=httpx.Timeout(10.0, read=None)) as resp:
            if resp.status_code >= 400:
                text = (await resp.aread()).decode("utf-8", "replace")
                raise _error_from_response(resp.status_code, text, None)
            async for line in resp.aiter_lines():
                if line.strip():
                    try:
                        yield json.loads(line)
                    except json.JSONDecodeError:
                        continue
    except (httpx.ConnectError, httpx.ConnectTimeout) as exc:
        raise OllamaUnavailableError(base_url) from exc
