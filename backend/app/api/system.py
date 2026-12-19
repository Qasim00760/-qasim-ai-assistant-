import json

from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.errors import AppError
from app.database.session import get_db
from app.services import models_service, ollama
from app.services.settings_service import load_settings

router = APIRouter(tags=["system"])


@router.get("/health", summary="Backend and Ollama status")
async def health(db: Session = Depends(get_db)):
    settings = load_settings(db)
    result = {
        "status": "ok",
        "app": get_settings().app_name,
        "version": get_settings().app_version,
        "ollama": {"url": settings.ollama_url, "connected": False, "version": None, "error": None},
    }
    try:
        result["ollama"]["version"] = await ollama.version(settings.ollama_url)
        result["ollama"]["connected"] = True
    except AppError as exc:
        result["ollama"]["error"] = exc.message
    return result


@router.get("/models", summary="Installed models, their abilities, and which model each assistant uses")
async def list_models(refresh: bool = False, db: Session = Depends(get_db)):
    settings = load_settings(db)
    out = {
        "connected": False,
        "error": None,
        "models": [],
        "assignments": {},
        "recommended": [],
        "free_disk_gb": models_service.free_disk_gb(),
    }
    try:
        models = await models_service.inventory(settings, refresh=refresh)
        out["connected"] = True
    except AppError as exc:
        out["error"] = exc.message
        models = []
    out["models"] = models

    def status(name: str, need: str | None = None):
        m = models_service.find(models, name) if name else None
        ok = bool(m) and (need is None or m["capabilities"].get(need))
        return {"model": (m["name"] if m else name) or None, "installed": ok}

    vision = models_service.pick_vision_model(models, settings)
    out["assignments"] = {
        "general": status(settings.general_model),
        "coding": status(settings.coding_model),
        "vision": {"model": vision["name"] if vision else (settings.vision_model or None), "installed": bool(vision)},
        "embedding": status(settings.embedding_model),
    }
    out["recommended"] = [
        {**r, "installed": bool(models_service.find(models, r["name"]))} for r in models_service.RECOMMENDED_MODELS
    ]
    return out


class PullRequest(BaseModel):
    name: str = Field(..., pattern=r"^[A-Za-z0-9._:/\-]{1,120}$")
    confirm: bool = Field(False, description="Must be true. Downloads only start after the user confirms.")


@router.post("/models/pull", summary="Download a model with Ollama (needs confirm=true). Streams progress.")
async def pull_model(req: PullRequest, db: Session = Depends(get_db)):
    if not req.confirm:
        raise AppError("Model downloads need your confirmation (confirm=true).", code="confirmation_required", status_code=428)
    settings = load_settings(db)
    models = await models_service.inventory(settings, refresh=True)
    if models_service.find(models, req.name):
        raise AppError(f"'{req.name}' is already installed.", code="already_installed", status_code=409)

    known = {m["name"]: m for m in models_service.RECOMMENDED_MODELS}
    need_gb = known.get(req.name, {}).get("size_gb", 0) + 2  # keep 2 GB spare
    free = models_service.free_disk_gb()
    if free >= 0 and free < need_gb:
        raise AppError(f"Not enough disk space: {free} GB free, about {need_gb} GB needed.", code="low_disk", status_code=507)

    async def events():
        try:
            async for item in ollama.pull_stream(settings.ollama_url, req.name):
                if item.get("error"):
                    yield f"event: error\ndata: {json.dumps({'message': item['error']})}\n\n"
                    return
                yield f"event: progress\ndata: {json.dumps(item)}\n\n"
        except AppError as exc:
            yield f"event: error\ndata: {json.dumps({'message': exc.message})}\n\n"
            return
        models_service.invalidate_inventory()
        ollama.clear_show_cache()
        yield "event: done\ndata: {}\n\n"

    return StreamingResponse(events(), media_type="text/event-stream", headers={"Cache-Control": "no-cache"})
