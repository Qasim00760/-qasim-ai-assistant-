"""Which models are installed, what they can do, and which one each assistant uses."""

from __future__ import annotations

import os
import shutil
import time
from pathlib import Path

from app.core.errors import AppError, ModelMissingError
from app.schemas.settings import AppSettings
from app.services import llm, ollama

# Sizes are approximate download sizes of the default (Q4) builds.
RECOMMENDED_MODELS = [
    {"name": "qwen2.5:3b", "role": "general", "size_gb": 1.9, "description": "Main model for general chat, writing, data and documents."},
    {"name": "qwen2.5-coder:3b", "role": "coding", "size_gb": 1.9, "description": "Coding Assistant model. Better at code than the general model."},
    {"name": "nomic-embed-text", "role": "embedding", "size_gb": 0.3, "description": "Small embedding model for meaning-based document search (RAG)."},
    {"name": "moondream", "role": "vision", "size_gb": 1.7, "description": "Lightweight vision model for the Image Assistant. Fastest on a laptop CPU."},
    {"name": "qwen2.5vl:3b", "role": "vision", "size_gb": 3.2, "description": "Stronger vision model (reads screenshots and charts better) but slower on CPU."},
]

MODE_ROLE = {
    "general": "general",
    "coding": "coding",
    "data": "general",
    "documents": "general",
    "image": "vision",
    "english": "general",
    "tools": "general",
}

_inventory_cache: dict = {"at": 0.0, "url": None, "data": None}
CACHE_SECONDS = 10


def normalize(name: str) -> str:
    name = (name or "").strip()
    if llm.is_cloud():
        return name
    if name and ":" not in name.split("/")[-1]:
        name += ":latest"
    return name


async def inventory(settings: AppSettings, refresh: bool = False) -> list[dict]:
    """Return installed models with detected capabilities. Raises if Ollama is down."""
    now = time.time()
    if (
        not refresh
        and _inventory_cache["data"] is not None
        and _inventory_cache["url"] == settings.ollama_url
        and now - _inventory_cache["at"] < CACHE_SECONDS
    ):
        return _inventory_cache["data"]
    if refresh:
        llm.clear_show_cache()

    if llm.is_cloud():
        models = await _groq_inventory()
        _inventory_cache.update({"at": now, "url": settings.ollama_url, "data": models})
        return models

    raw = await ollama.list_models(settings.ollama_url)
    models = []
    for m in raw:
        name = m.get("name") or m.get("model")
        if not name:
            continue
        info = await ollama.show(settings.ollama_url, name)
        details = m.get("details") or info.get("details") or {}
        caps = ollama.detect_capabilities(name, details, info.get("capabilities") or [])
        models.append(
            {
                "name": name,
                "size_bytes": m.get("size", 0),
                "modified_at": m.get("modified_at"),
                "family": details.get("family"),
                "parameter_size": details.get("parameter_size"),
                "quantization": details.get("quantization_level"),
                "capabilities": caps,
            }
        )
    models.sort(key=lambda x: x["name"])
    _inventory_cache.update({"at": now, "url": settings.ollama_url, "data": models})
    return models


async def _groq_inventory() -> list[dict]:
    from app.services import groq

    out = []
    for m in await groq.list_models():
        name = m.get("id")
        if not name:
            continue
        caps = groq.detect_capabilities(name)
        if not caps["chat"]:
            continue  # speech and safety models are not chat models
        out.append(
            {
                "name": name,
                "size_bytes": 0,
                "modified_at": None,
                "family": m.get("owned_by"),
                "parameter_size": None,
                "quantization": None,
                "context_window": m.get("context_window"),
                "capabilities": caps,
            }
        )
    out.sort(key=lambda x: x["name"])
    return out


# Used on the live site when a chosen model has been retired by Groq
GROQ_FALLBACK = ["openai/gpt-oss-120b", "openai/gpt-oss-20b", "llama-3.3-70b-versatile", "llama-3.1-8b-instant"]


def _groq_pick(models: list[dict], wanted: list[str], need: str | None = None) -> dict | None:
    for name in wanted:
        if not name:
            continue
        m = find(models, name)
        if m and (need is None or m["capabilities"].get(need)):
            return m
    for m in models:
        if need is None or m["capabilities"].get(need):
            return m
    return None


def invalidate_inventory() -> None:
    _inventory_cache.update({"at": 0.0, "data": None})


def find(models: list[dict], name: str) -> dict | None:
    target = normalize(name)
    for m in models:
        if normalize(m["name"]) == target:
            return m
    return None


def pick_vision_model(models: list[dict], settings: AppSettings) -> dict | None:
    if settings.vision_model:
        m = find(models, settings.vision_model)
        return m if m and m["capabilities"]["vision"] else None
    for m in models:
        if m["capabilities"]["vision"]:
            return m
    return None


def pick_embedding_model(models: list[dict], settings: AppSettings) -> dict | None:
    if settings.embedding_model:
        m = find(models, settings.embedding_model)
        if m:
            return m
    return None


def vision_unavailable_error() -> AppError:
    if llm.is_cloud():
        return AppError(
            "No image-reading model is available on Groq right now. Choose a vision model in Settings, or try again later.",
            code="vision_unavailable",
            status_code=409,
        )
    return AppError(
        "No vision model is installed, so images cannot be analyzed yet. A text model cannot see images. "
        "Install a small vision model with: ollama pull moondream  (about 1.7 GB), then press Refresh models.",
        code="vision_unavailable",
        status_code=409,
        details={"install_command": "ollama pull moondream", "alternative_command": "ollama pull qwen2.5vl:3b"},
    )


async def resolve_model(settings: AppSettings, mode: str, requested: str | None, needs_vision: bool = False) -> str:
    models = await inventory(settings)
    role = MODE_ROLE.get(mode, "general")
    if needs_vision:
        role = "vision"

    if llm.is_cloud():
        return _resolve_groq(models, settings, role, requested)

    if requested:
        m = find(models, requested)
        if not m:
            raise ModelMissingError(requested, purpose=f"the {mode} assistant")
        if role == "vision" and not m["capabilities"]["vision"]:
            raise AppError(
                f"'{m['name']}' is a text model and cannot read images. Choose a vision model for image questions.",
                code="vision_unavailable",
                status_code=409,
                details={"install_command": "ollama pull moondream"},
            )
        if m["capabilities"]["embedding"]:
            raise AppError(f"'{m['name']}' is an embedding model and cannot chat. Choose a chat model.", code="model_unsupported", status_code=409)
        return m["name"]

    if role == "vision":
        m = pick_vision_model(models, settings)
        if not m:
            raise vision_unavailable_error()
        return m["name"]

    if role == "coding":
        m = find(models, settings.coding_model)
        if not m:
            alt = find(models, settings.general_model)
            raise ModelMissingError(settings.coding_model, purpose="the Coding Assistant", alternative=alt["name"] if alt else None)
        return m["name"]

    m = find(models, settings.general_model)
    if not m:
        raise ModelMissingError(settings.general_model, purpose="the General Assistant")
    return m["name"]


def models_dir() -> Path:
    custom = os.environ.get("OLLAMA_MODELS")
    if custom:
        return Path(custom)
    return Path.home() / ".ollama" / "models"


def free_disk_gb() -> float:
    path = models_dir()
    probe = path if path.exists() else Path.home()
    try:
        return round(shutil.disk_usage(probe).free / 1024**3, 1)
    except OSError:
        return -1.0


def _resolve_groq(models: list[dict], settings: AppSettings, role: str, requested: str | None) -> str:
    from app.core.config import get_settings

    env = get_settings()
    if role == "vision":
        m = _groq_pick(models, [requested or "", settings.vision_model, env.groq_vision_model], need="vision")
        if not m:
            raise vision_unavailable_error()
        return m["name"]
    if requested:
        m = find(models, requested)
        if not m:
            raise AppError(f"Groq does not offer '{requested}'. Choose another model.", code="model_missing", status_code=409)
        return m["name"]
    first = settings.coding_model if role == "coding" else settings.general_model
    m = _groq_pick(models, [first, settings.general_model, *GROQ_FALLBACK])
    if not m:
        raise AppError("Groq returned no chat models. Try again in a minute.", code="provider_error", status_code=502)
    return m["name"]
