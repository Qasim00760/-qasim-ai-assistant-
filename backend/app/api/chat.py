from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.database.session import get_db
from app.schemas.chat import ChatRequest, ToolRequest
from app.services import chat_service, models_service, prompts
from app.services.settings_service import load_settings

router = APIRouter(tags=["chat"])

SSE_HEADERS = {"Cache-Control": "no-cache", "X-Accel-Buffering": "no"}


@router.post("/chat/stream", summary="Send a message and stream the answer (Server-Sent Events)")
async def chat_stream(req: ChatRequest, db: Session = Depends(get_db)):
    """Events: `meta` (conversation and model), `token` (text pieces), `done` (saved message), `error`."""
    turn = await chat_service.prepare(db, req)
    return StreamingResponse(chat_service.stream_turn(turn, req.temperature), media_type="text/event-stream", headers=SSE_HEADERS)


@router.post("/chat", summary="Send a message and get the full answer in one response")
async def chat(req: ChatRequest, db: Session = Depends(get_db)):
    turn = await chat_service.prepare(db, req)
    text = []
    meta = {}
    final = {}
    import json

    async for event in chat_service.stream_turn(turn, req.temperature):
        name, data = event.split("\n", 1)
        payload = json.loads(data.removeprefix("data: ").strip())
        kind = name.removeprefix("event: ")
        if kind == "meta":
            meta = payload
        elif kind == "token":
            text.append(payload["content"])
        elif kind == "error":
            raise AppError(payload["message"], code=payload.get("code", "ollama_error"), status_code=502)
        elif kind == "done":
            final = payload
    return {
        "conversation_id": meta.get("conversation_id"),
        "model": meta.get("model"),
        "message": final.get("message"),
        "sources": meta.get("sources", []),
        "stats": final.get("stats", {}),
    }


@router.get("/tools", summary="List the AI Tools and their options")
def list_tools():
    return prompts.tools_catalog()


@router.post("/tools/run", summary="Run an AI Tool and stream the result (not saved to history)")
async def run_tool(req: ToolRequest, db: Session = Depends(get_db)):
    settings = load_settings(db)
    system = prompts.tool_system_prompt(req.tool, req.options)
    mode = "coding" if req.tool == "explain_code" else "tools"
    try:
        model = await models_service.resolve_model(settings, mode, req.model)
    except AppError as exc:
        # The code explainer works fine with the general model if the coder is missing
        if exc.code != "model_missing" or mode != "coding" or req.model:
            raise
        model = await models_service.resolve_model(settings, "general", None)
    return StreamingResponse(chat_service.stream_tool(settings, model, system, req.input), media_type="text/event-stream", headers=SSE_HEADERS)
