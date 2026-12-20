"""Qasim AI Assistant - FastAPI backend.

Run from the backend folder:
    python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
"""

import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.api import auth as auth_api, chat, conversations, files, settings, system, voice
from app.core import auth
from app.core.config import get_settings
from app.core.errors import AppError
from app.core.logging import setup_logging
from app.database.session import init_db
from app.services import llm

log = logging.getLogger("app")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    setup_logging()
    try:
        init_db()
    except Exception as exc:  # e.g. a wrong DATABASE_URL: keep running so the page can show the reason
        log.error("Database not ready at startup: %s", str(exc).splitlines()[0][:200])
    cfg = get_settings()
    log.info("%s %s started. Data folder: %s", cfg.app_name, cfg.app_version, cfg.data_dir)
    yield
    await llm.close_client()
    log.info("Backend stopped cleanly")


def create_app() -> FastAPI:
    cfg = get_settings()
    app = FastAPI(
        title="Qasim AI Assistant API",
        version=cfg.app_version,
        description="API for Qasim AI Assistant. On a laptop it uses Ollama; on the live site it uses Groq.",
        docs_url=None if cfg.app_password else "/docs",
        redoc_url=None if cfg.app_password else "/redoc",
        openapi_url=None if cfg.app_password else "/openapi.json",
        lifespan=lifespan,
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=cfg.cors_origins,
        allow_credentials=False,
        allow_methods=["GET", "POST", "PATCH", "DELETE"],
        allow_headers=["Content-Type"],
    )

    @app.middleware("http")
    async def _require_login(request: Request, call_next):
        path = request.url.path
        if (
            auth.required()
            and path.startswith("/api")
            and path not in auth.PUBLIC_PATHS
            and request.method != "OPTIONS"
            and not auth.valid_token(request.cookies.get(auth.COOKIE))
        ):
            return JSONResponse(status_code=401, content={"error": {"code": "auth_required", "message": "Please log in."}})
        return await call_next(request)

    @app.exception_handler(AppError)
    async def _app_error(_req: Request, exc: AppError):
        return JSONResponse(status_code=exc.status_code, content=exc.to_dict())

    @app.exception_handler(RequestValidationError)
    async def _validation(_req: Request, exc: RequestValidationError):
        first = exc.errors()[0] if exc.errors() else {}
        where = ".".join(str(p) for p in first.get("loc", []) if p != "body")
        msg = f"{where}: {first.get('msg', 'invalid input')}" if where else first.get("msg", "Invalid input")
        return JSONResponse(status_code=422, content={"error": {"code": "validation_error", "message": msg}})

    @app.exception_handler(Exception)
    async def _unexpected(_req: Request, exc: Exception):
        log.exception("Unhandled error")
        return JSONResponse(status_code=500, content={"error": {"code": "internal_error", "message": "Unexpected server error. See the backend log."}})

    for router in (auth_api.router, system.router, chat.router, conversations.router, files.router, settings.router, voice.router):
        app.include_router(router, prefix="/api")

    @app.get("/", include_in_schema=False)
    def root():
        return {"app": cfg.app_name, "docs": "/docs", "health": "/api/health"}

    return app


app = create_app()
