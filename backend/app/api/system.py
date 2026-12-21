import json

from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.errors import AppError
from app.database.session import get_db
from app.services import llm, models_service, ollama
from app.services.settings_service import load_settings

router = APIRouter(tags=["system"])


@router.get("/health", summary="Backend and Ollama status")
async def health():
    # Health must answer even when the database is down, so it can say why.
    db_error = None
    try:
        gen = get_db()
        db = next(gen)
        try:
            settings = load_settings(db)
        finally:
            gen.close()
    except AppError as exc:
        db_error = exc.message
        from app.services.settings_service import _defaults

        settings = _defaults()
    cloud = llm.is_cloud()
    result = {
        "status": "ok",
        "app": get_settings().app_name,
        "version": get_settings().app_version,
        "provider": "groq" if cloud else "ollama",
        "features": {"web_search": bool(get_settings().tavily_api_key)},
        # "ollama" describes the AI engine; on the live site that engine is Groq
        "ollama": {"url": "Groq cloud" if cloud else settings.ollama_url, "connected": False, "version": None, "error": None},
    }
    from app.core.config import ON_VERCEL

    cfg = get_settings()
    warnings = []
    if ON_VERCEL and not cfg.database_url:
        warnings.append(
            "This deployment has no DATABASE_URL, so chats and files are lost when the server restarts. "
            "In Vercel open Settings > Environment Variables, check DATABASE_URL is there for Production, "
            "then open Deployments and Redeploy the latest one (new variables only reach new deployments)."
        )
    elif ON_VERCEL and not cfg.uses_postgres:
        scheme = cfg.database_url.split("://", 1)[0][:20] if "://" in cfg.database_url else cfg.database_url[:4] + "..."
        warnings.append(
            f"DATABASE_URL is set but is not a Postgres link (it starts with '{scheme}'), so chats are not saved. "
            "It must start with postgresql:// . Easiest fix: in Vercel open Storage > Create Database > Neon and connect it to this project, "
            "then Redeploy."
        )
    if ON_VERCEL and not cfg.app_password:
        warnings.append("APP_PASSWORD is not set, so anyone with the link can use this site and your free Groq limit. Add it in Vercel and redeploy.")
    if db_error:
        warnings.append(db_error)
    result["warnings"] = warnings
    try:
        result["ollama"]["version"] = await llm.version(settings.ollama_url)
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
        "free_disk_gb": -1.0 if llm.is_cloud() else models_service.free_disk_gb(),
        "provider": "groq" if llm.is_cloud() else "ollama",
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
    if llm.is_cloud():
        try:
            g = models_service._resolve_groq(models, settings, "general", None) if models else None
            c = models_service._resolve_groq(models, settings, "coding", None) if models else None
            v = models_service._groq_pick(models, [settings.vision_model, get_settings().groq_vision_model], need="vision")
        except AppError:
            g = c = None
            v = None
        out["assignments"] = {
            "general": {"model": g or settings.general_model, "installed": bool(g)},
            "coding": {"model": c or settings.coding_model, "installed": bool(c)},
            "vision": {"model": v["name"] if v else (settings.vision_model or None), "installed": bool(v)},
            "embedding": {"model": None, "installed": False},
        }
        out["recommended"] = []
        return out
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
    if llm.is_cloud():
        raise AppError("Models do not need downloading on the live site; Groq runs them.", code="not_supported", status_code=409)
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
        llm.clear_show_cache()
        yield "event: done\ndata: {}\n\n"

    return StreamingResponse(events(), media_type="text/event-stream", headers={"Cache-Control": "no-cache"})
