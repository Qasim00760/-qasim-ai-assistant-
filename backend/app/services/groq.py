"""Client for the Groq cloud API (OpenAI-compatible, https://console.groq.com/docs/api-reference).

It offers the same functions as services/ollama.py, so the rest of the app does not care which one runs.
Chunks are returned in Ollama's shape: {"message": {"content": "..."}, "done": bool}.
"""

from __future__ import annotations

import json
import logging
import re
import time
from collections.abc import AsyncIterator
from typing import Any

import httpx

from app.core.config import get_settings
from app.core.errors import AppError

log = logging.getLogger("groq")

# Models that are not for chatting
NON_CHAT_HINTS = ("whisper", "orpheus", "playai", "tts", "guard", "safeguard", "distil-whisper")
VISION_HINTS = ("vision", "-vl", "vl-", "llama-4", "scout", "maverick", "qwen3.6", "qwen3.8", "qwen3.5", "gemma-3", "pixtral")
CODING_HINTS = ("coder", "code", "gpt-oss", "kimi", "qwen")

_client: httpx.AsyncClient | None = None
_models_cache: dict = {"at": 0.0, "data": None}
MODELS_CACHE_SECONDS = 300


class GroqKeyMissing(AppError):
    def __init__(self) -> None:
        super().__init__(
            "The Groq API key is not set. Add GROQ_API_KEY in the Vercel project settings (Environment Variables) and redeploy.",
            code="provider_not_configured",
            status_code=503,
        )


def client() -> httpx.AsyncClient:
    global _client
    if _client is None or _client.is_closed:
        s = get_settings()
        _client = httpx.AsyncClient(timeout=httpx.Timeout(s.groq_timeout, connect=10.0))
    return _client


async def close_client() -> None:
    global _client
    if _client is not None:
        await _client.aclose()
        _client = None


def _headers() -> dict:
    key = get_settings().groq_api_key.strip()
    if not key:
        raise GroqKeyMissing()
    return {"Authorization": f"Bearer {key}"}


def _url(path: str) -> str:
    return get_settings().groq_base_url.rstrip("/") + path


def _error(status: int, body: str, model: str | None) -> AppError:
    try:
        err = json.loads(body).get("error") or {}
        message = err.get("message") if isinstance(err, dict) else str(err)
        code = err.get("code") if isinstance(err, dict) else None
    except Exception:
        message, code = body[:300] or f"HTTP {status}", None
    message = message or f"HTTP {status}"
    if status == 401:
        return AppError("Groq did not accept the API key. Check GROQ_API_KEY in Vercel and redeploy.", code="provider_auth", status_code=502)
    if status == 429:
        return AppError(
            "The free Groq limit is used up for the moment. Wait a minute and try again, or pick a smaller model in Settings. "
            f"({message})",
            code="rate_limited",
            status_code=429,
        )
    if status == 404 or code == "model_not_found" or re.search(r"model .* (does not exist|not found|decommissioned)", message, re.I):
        return AppError(
            f"Groq does not offer the model '{model}' any more. Choose another model in Settings.",
            code="model_missing",
            status_code=409,
            details={"model": model},
        )
    if status == 413 or "too large" in message.lower() or "context" in message.lower() and "length" in message.lower():
        return AppError(f"The question and its files are too long for this model. Shorten them or use fewer files. ({message})", code="too_long", status_code=413)
    return AppError(f"Groq error: {message}", code="provider_error", status_code=502)


async def _request(method: str, path: str, **kwargs: Any) -> Any:
    try:
        resp = await client().request(method, _url(path), headers=_headers(), **kwargs)
    except httpx.ReadTimeout as exc:
        raise AppError("Groq took too long to answer. Try again.", code="provider_timeout", status_code=504) from exc
    except httpx.TransportError as exc:  # connection refused, DNS, proxy, dropped connection
        raise AppError("Could not reach Groq. Check the internet connection and try again.", code="provider_unavailable", status_code=503) from exc
    if resp.status_code >= 400:
        raise _error(resp.status_code, resp.text, (kwargs.get("json") or {}).get("model"))
    return resp.json() if resp.content else {}


# ------------------------------------------------------------------ models

def detect_capabilities(name: str) -> dict:
    n = name.lower()
    chat = not any(h in n for h in NON_CHAT_HINTS)
    return {
        "chat": chat,
        "vision": chat and any(h in n for h in VISION_HINTS),
        "embedding": False,
        "coding": chat and any(h in n for h in CODING_HINTS),
        "speech": "whisper" in n,
    }


async def list_models(_base_url: str | None = None) -> list[dict]:
    now = time.time()
    if _models_cache["data"] is not None and now - _models_cache["at"] < MODELS_CACHE_SECONDS:
        return _models_cache["data"]
    data = await _request("GET", "/models")
    models = [m for m in data.get("data", []) if m.get("active", True) is not False]
    _models_cache.update({"at": now, "data": models})
    return models


def clear_show_cache() -> None:
    _models_cache.update({"at": 0.0, "data": None})


async def version(_base_url: str | None = None) -> str:
    await list_models()
    return "groq"


# ------------------------------------------------------------------ chat

def _convert(messages: list[dict]) -> list[dict]:
    """Ollama style images ("images": [base64]) -> OpenAI style content parts."""
    out = []
    for m in messages:
        images = m.get("images") or []
        if images:
            parts: list[dict] = [{"type": "text", "text": m.get("content") or "Describe this image."}]
            for b64 in images[:5]:
                parts.append({"type": "image_url", "image_url": {"url": f"data:image/jpeg;base64,{b64}"}})
            out.append({"role": m["role"], "content": parts})
        else:
            out.append({"role": m["role"], "content": m.get("content", "")})
    return out


def _extra_params(model: str) -> dict:
    n = model.lower()
    if "gpt-oss" in n:
        return {"reasoning_effort": "low"}  # faster answers; reasoning text is never shown
    if "qwen3" in n:
        return {"reasoning_format": "hidden"}
    return {}


class _ThinkFilter:
    """Removes <think>...</think> blocks that some models put in the answer, even when split across chunks."""

    def __init__(self) -> None:
        self.buf = ""
        self.inside = False

    def feed(self, text: str) -> str:
        self.buf += text
        out = []
        while self.buf:
            if self.inside:
                end = self.buf.find("</think>")
                if end == -1:
                    self.buf = self.buf[-8:]  # keep a possible partial closing tag
                    return "".join(out)
                self.buf = self.buf[end + 8 :].lstrip("\n")
                self.inside = False
            else:
                start = self.buf.find("<think>")
                if start == -1:
                    # hold back a possible partial "<think" at the end
                    cut = self.buf.rfind("<")
                    if cut != -1 and "<think>".startswith(self.buf[cut:]):
                        out.append(self.buf[:cut])
                        self.buf = self.buf[cut:]
                    else:
                        out.append(self.buf)
                        self.buf = ""
                    return "".join(out)
                out.append(self.buf[:start])
                self.buf = self.buf[start + 7 :]
                self.inside = True
        return "".join(out)

    def flush(self) -> str:
        rest = "" if self.inside else self.buf
        self.buf = ""
        return rest


async def chat_stream(
    _base_url: str | None,
    model: str,
    messages: list[dict],
    *,
    temperature: float | None = None,
    max_tokens: int | None = None,
    context_length: int | None = None,  # noqa: ARG001 - Groq models have large fixed windows
    keep_alive: str | None = None,  # noqa: ARG001 - Ollama only
) -> AsyncIterator[dict]:
    body: dict[str, Any] = {"model": model, "messages": _convert(messages), "stream": True}
    if temperature is not None:
        body["temperature"] = temperature
    if max_tokens is not None:
        body["max_completion_tokens"] = max_tokens
    extra = _extra_params(model)
    body.update(extra)
    started = time.time()
    tokens = 0
    finish = None
    think = _ThinkFilter()

    for attempt in (1, 2):
        try:
            async with client().stream("POST", _url("/chat/completions"), headers=_headers(), json=body) as resp:
                if resp.status_code >= 400:
                    text = (await resp.aread()).decode("utf-8", "replace")
                    # An optional speed setting not supported by this model: retry once without it
                    if attempt == 1 and resp.status_code == 400 and extra and any(k in text for k in extra):
                        for k in extra:
                            body.pop(k, None)
                        log.info("Retrying %s without %s", model, list(extra))
                        continue
                    raise _error(resp.status_code, text, model)
                async for line in resp.aiter_lines():
                    line = line.strip()
                    if not line.startswith("data:"):
                        continue
                    payload = line[5:].strip()
                    if payload == "[DONE]":
                        break
                    try:
                        chunk = json.loads(payload)
                    except json.JSONDecodeError:
                        continue
                    if chunk.get("error"):
                        raise _error(500, json.dumps(chunk), model)
                    for choice in chunk.get("choices") or []:
                        piece = (choice.get("delta") or {}).get("content") or ""
                        if piece:
                            tokens += 1
                            clean = think.feed(piece)
                            if clean:
                                yield {"message": {"content": clean}, "done": False}
                        if choice.get("finish_reason"):
                            finish = choice["finish_reason"]
                    usage = (chunk.get("x_groq") or {}).get("usage") or chunk.get("usage")
                    if usage and usage.get("completion_tokens"):
                        tokens = usage["completion_tokens"]
            break
        except httpx.ReadTimeout as exc:
            raise AppError("Groq stopped answering (timeout). Try again.", code="provider_timeout", status_code=504) from exc
        except httpx.TransportError as exc:
            raise AppError("Could not reach Groq. Check the internet connection and try again.", code="provider_unavailable", status_code=503) from exc

    rest = think.flush()
    if rest:
        yield {"message": {"content": rest}, "done": False}
    seconds = time.time() - started
    yield {
        "message": {"content": ""},
        "done": True,
        "done_reason": finish or "stop",
        "eval_count": tokens,
        "eval_duration": int(seconds * 1e9),
        "total_duration": int(seconds * 1e9),
    }


async def chat(base_url: str | None, model: str, messages: list[dict], **kwargs: Any) -> str:
    parts: list[str] = []
    async for chunk in chat_stream(base_url, model, messages, **kwargs):
        parts.append((chunk.get("message") or {}).get("content", ""))
    return "".join(parts)


async def embed(_base_url: str | None, model: str, _inputs: list[str]) -> list[list[float]]:
    raise AppError("Groq has no embedding models; keyword search is used for documents.", code="embedding_failed", status_code=409)


async def pull_stream(_base_url: str | None, _name: str) -> AsyncIterator[dict]:
    raise AppError("Models do not need downloading on the live site; Groq runs them.", code="not_supported", status_code=409)
    yield {}  # pragma: no cover - makes this an async generator


# ------------------------------------------------------------------ speech

async def transcribe(audio: bytes, filename: str, model: str, language: str | None) -> dict:
    files = {"file": (filename, audio, "audio/wav")}
    form: dict[str, str] = {"model": model, "response_format": "verbose_json", "temperature": "0"}
    if language:
        form["language"] = language
    data = await _request("POST", "/audio/transcriptions", files=files, data=form)
    return {
        "text": (data.get("text") or "").strip(),
        "language": data.get("language"),
        "duration": round(float(data.get("duration") or 0.0), 1),
    }
