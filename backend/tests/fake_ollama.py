"""A tiny stand-in for the Ollama API, used ONLY for automated tests.

It speaks the same HTTP API as Ollama (/api/tags, /api/show, /api/chat, /api/embed, /api/pull)
but its "answers" are simple echo text. It lets the tests check streaming, stopping, history,
model detection and RAG plumbing on machines where real models cannot be downloaded.

Run:  python -m uvicorn tests.fake_ollama:app --port 11434
"""

import asyncio
import hashlib
import json
import math
import os
import re

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse, StreamingResponse

app = FastAPI()

MODELS = [m for m in os.environ.get("FAKE_MODELS", "qwen2.5:3b,nomic-embed-text:latest").split(",") if m]
TOKEN_DELAY = float(os.environ.get("FAKE_TOKEN_DELAY", "0.01"))
STATE = {"active_streams": 0, "cancelled_streams": 0, "completed_streams": 0, "last_request": None}


def _family(name: str) -> dict:
    if "embed" in name:
        return {"family": "nomic-bert", "families": ["nomic-bert"], "parameter_size": "137M", "quantization_level": "F16"}
    if "moondream" in name or "vl" in name or "llava" in name:
        return {"family": "moondream", "families": ["moondream", "clip"], "parameter_size": "1.4B", "quantization_level": "Q4_0"}
    return {"family": "qwen2", "families": ["qwen2"], "parameter_size": "3.1B", "quantization_level": "Q4_K_M"}


def _caps(name: str) -> list[str]:
    if "embed" in name:
        return ["embedding"]
    if "moondream" in name or "vl" in name or "llava" in name:
        return ["completion", "vision"]
    return ["completion", "tools"]


def _norm(name: str) -> str:
    return name if ":" in name else name + ":latest"


def _installed(name: str) -> bool:
    return _norm(name) in {_norm(m) for m in MODELS}


@app.get("/api/version")
def version():
    return {"version": "0.0.0-fake"}


@app.get("/api/tags")
def tags():
    return {"models": [{"name": _norm(m), "model": _norm(m), "size": 1_900_000_000, "modified_at": "2026-12-19T00:00:00Z", "details": _family(m)} for m in MODELS]}


@app.post("/api/show")
async def show(req: Request):
    body = await req.json()
    name = body.get("model") or body.get("name")
    if not _installed(name):
        return JSONResponse({"error": f"model '{name}' not found"}, status_code=404)
    return {"details": _family(name), "capabilities": _caps(name), "modelfile": "..."}


@app.post("/api/chat")
async def chat(req: Request):
    body = await req.json()
    STATE["last_request"] = body
    model = body["model"]
    if not _installed(model):
        return JSONResponse({"error": f"model '{model}' not found, try pulling it first"}, status_code=404)
    messages = body["messages"]
    last = messages[-1]
    system = messages[0]["content"] if messages and messages[0]["role"] == "system" else ""
    if last.get("images") and "vision" not in _caps(model):
        return JSONResponse({"error": f"{model} does not support images"}, status_code=400)

    words = [f"Fake answer from {model}.", f"You asked: {last['content'][:80]}."]
    if last.get("images"):
        words.append(f"I received {len(last['images'])} image(s).")
    if "Document excerpts:" in system and "[1]" in system:
        words.append("According to the document [1].")
    if "Dataset profile computed with pandas" in system:
        m = re.search(r"Rows: (\d+)", system)
        words.append(f"The dataset has {m.group(1) if m else '?'} rows.")
    words.append(f"History messages: {len(messages) - 2}.")
    n_words = int(body.get("options", {}).get("num_predict", 1024))
    filler = " ".join(f"word{i}" for i in range(min(n_words, 40)))
    text = " ".join(words) + " " + filler

    async def gen():
        STATE["active_streams"] += 1
        tokens = re.findall(r"\S+\s*", text)
        try:
            for t in tokens:
                yield json.dumps({"model": model, "message": {"role": "assistant", "content": t}, "done": False}) + "\n"
                await asyncio.sleep(TOKEN_DELAY)
            yield json.dumps({"model": model, "message": {"role": "assistant", "content": ""}, "done": True, "done_reason": "stop", "eval_count": len(tokens), "eval_duration": 1_000_000_000, "total_duration": 1_500_000_000}) + "\n"
            STATE["completed_streams"] += 1
        except asyncio.CancelledError:
            STATE["cancelled_streams"] += 1
            raise
        finally:
            STATE["active_streams"] -= 1

    return StreamingResponse(gen(), media_type="application/x-ndjson")


def _vector(text: str, dim: int = 64) -> list[float]:
    vec = [0.0] * dim
    for tok in re.findall(r"\w+", text.lower()):
        h = int(hashlib.md5(tok.encode()).hexdigest(), 16)
        vec[h % dim] += 1.0
    norm = math.sqrt(sum(v * v for v in vec)) or 1.0
    return [v / norm for v in vec]


@app.post("/api/embed")
async def embed(req: Request):
    body = await req.json()
    if not _installed(body["model"]):
        return JSONResponse({"error": f"model '{body['model']}' not found"}, status_code=404)
    inputs = body["input"] if isinstance(body["input"], list) else [body["input"]]
    return {"model": body["model"], "embeddings": [_vector(t) for t in inputs]}


@app.post("/api/pull")
async def pull(req: Request):
    body = await req.json()
    name = body.get("model") or body.get("name")

    async def gen():
        for status in ("pulling manifest", "downloading", "verifying sha256 digest", "writing manifest", "success"):
            item = {"status": status}
            if status == "downloading":
                item.update({"total": 100, "completed": 100})
            yield json.dumps(item) + "\n"
            await asyncio.sleep(0.01)
        MODELS.append(name)

    return StreamingResponse(gen(), media_type="application/x-ndjson")


@app.get("/debug/state")
def state():
    return {**STATE, "models": MODELS}
