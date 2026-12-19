"""End-to-end API tests. Ollama is replaced by tests/fake_ollama.py."""

import json
import time

import pandas as pd


def sse_events(text: str) -> list[tuple[str, dict]]:
    events = []
    for block in text.strip().split("\n\n"):
        name, data = block.split("\n", 1)
        events.append((name.removeprefix("event: "), json.loads(data.removeprefix("data: "))))
    return events


def stream_chat(client, **body):
    res = client.post("/api/chat/stream", json=body)
    return res, (sse_events(res.text) if res.status_code == 200 else None)


def wait_ready(client, doc_id, timeout=10):
    end = time.time() + timeout
    while time.time() < end:
        doc = client.get(f"/api/documents/{doc_id}").json()
        if doc["status"] != "processing":
            return doc
        time.sleep(0.1)
    raise AssertionError("document not processed in time")


# ------------------------------------------------------------------ health and models

def test_health_reports_ollama(client):
    data = client.get("/api/health").json()
    assert data["status"] == "ok"
    assert data["ollama"]["connected"] is True


def test_models_detect_capabilities(client, fake_models):
    fake_models("qwen2.5:3b", "nomic-embed-text:latest", "moondream:latest")
    data = client.get("/api/models?refresh=true").json()
    caps = {m["name"]: m["capabilities"] for m in data["models"]}
    assert caps["qwen2.5:3b"]["chat"] and not caps["qwen2.5:3b"]["vision"]
    assert caps["moondream:latest"]["vision"]
    assert caps["nomic-embed-text:latest"]["embedding"] and not caps["nomic-embed-text:latest"]["chat"]
    assert data["assignments"]["general"]["installed"] is True
    assert data["assignments"]["coding"]["installed"] is False
    assert data["assignments"]["vision"]["model"] == "moondream:latest"


def test_ollama_down_gives_clear_error(client):
    client.post("/api/settings", json={"ollama_url": "http://127.0.0.1:9"})
    try:
        assert client.get("/api/health").json()["ollama"]["connected"] is False
        res = client.post("/api/chat/stream", json={"message": "hi"})
        assert res.status_code == 503
        assert res.json()["error"]["code"] == "ollama_unavailable"
    finally:
        client.post("/api/settings/reset")


# ------------------------------------------------------------------ chat

def test_chat_stream_saves_history_and_context(client):
    res, events = stream_chat(client, message="Python kya hai?", mode="general")
    assert res.status_code == 200
    kinds = [e[0] for e in events]
    assert kinds[0] == "meta" and kinds[-1] == "done" and "token" in kinds
    conv_id = events[0][1]["conversation_id"]
    answer = "".join(d["content"] for k, d in events if k == "token")
    assert answer.startswith("Fake answer from qwen2.5:3b")

    # second turn sends the earlier messages as context
    _, events2 = stream_chat(client, message="Aur list?", conversation_id=conv_id)
    text2 = "".join(d["content"] for k, d in events2 if k == "token")
    assert "History messages: 2" in text2

    conv = client.get(f"/api/conversations/{conv_id}").json()
    assert [m["role"] for m in conv["messages"]] == ["user", "assistant", "user", "assistant"]
    assert conv["title"] == "Python kya hai?"


def test_non_streaming_chat(client):
    data = client.post("/api/chat", json={"message": "Hello", "mode": "english"}).json()
    assert data["message"]["content"].startswith("Fake answer")
    assert data["model"] == "qwen2.5:3b"


def test_regenerate_replaces_last_answer(client):
    _, events = stream_chat(client, message="Tell me a fact")
    cid = events[0][1]["conversation_id"]
    _, ev2 = stream_chat(client, conversation_id=cid, regenerate=True)
    assert ev2[-1][0] == "done"
    msgs = client.get(f"/api/conversations/{cid}").json()["messages"]
    assert [m["role"] for m in msgs] == ["user", "assistant"]


def test_coding_model_missing_offers_alternative(client):
    res = client.post("/api/chat/stream", json={"message": "write code", "mode": "coding"})
    assert res.status_code == 409
    err = res.json()["error"]
    assert err["code"] == "model_missing"
    assert err["details"]["install_command"] == "ollama pull qwen2.5-coder:3b"
    assert err["details"]["alternative"] == "qwen2.5:3b"
    # nothing is saved when the model is missing
    assert not any(c["title"] == "write code" for c in client.get("/api/conversations").json())
    # the user can explicitly choose the general model
    res2, events = stream_chat(client, message="write code", mode="coding", model="qwen2.5:3b")
    assert res2.status_code == 200 and events[0][1]["model"] == "qwen2.5:3b"


def test_unknown_model_is_rejected(client):
    res = client.post("/api/chat/stream", json={"message": "hi", "model": "llama9:70b"})
    assert res.status_code == 409 and res.json()["error"]["code"] == "model_missing"


def test_empty_message_rejected(client):
    res = client.post("/api/chat/stream", json={"message": "   "})
    assert res.status_code == 422


# ------------------------------------------------------------------ conversations

def test_conversation_rename_search_delete(client):
    _, events = stream_chat(client, message="Unique zebra question")
    cid = events[0][1]["conversation_id"]
    assert client.patch(f"/api/conversations/{cid}", json={"title": "Zebra chat"}).json()["title"] == "Zebra chat"
    found = client.get("/api/conversations", params={"q": "zebra"}).json()
    assert any(c["id"] == cid for c in found)
    assert any(c.get("snippet") for c in found if c["id"] == cid)
    assert client.delete(f"/api/conversations/{cid}").status_code == 204
    assert client.get(f"/api/conversations/{cid}").status_code == 404


def test_clear_all_history(client):
    stream_chat(client, message="to be deleted")
    assert client.delete("/api/history").json()["deleted_conversations"] >= 1
    assert client.get("/api/conversations").json() == []


# ------------------------------------------------------------------ uploads and security

def test_upload_rejects_bad_files(client, samples):
    with open(samples / "fake.pdf", "rb") as f:
        r = client.post("/api/upload", files={"file": ("fake.pdf", f)}, data={"purpose": "document"})
    assert r.status_code == 400 and r.json()["error"]["code"] == "invalid_file"

    r = client.post("/api/upload", files={"file": ("../../evil.exe", b"MZ...")}, data={"purpose": "document"})
    assert r.status_code == 415

    r = client.post("/api/upload", files={"file": ("x.txt", b"")}, data={"purpose": "document"})
    assert r.json()["error"]["code"] == "empty_file"


def test_upload_path_traversal_name_is_ignored(client, samples):
    r = client.post("/api/upload", files={"file": ("..\\..\\windows\\notes.txt", b"hello world")}, data={"purpose": "document"})
    assert r.status_code == 200
    item = r.json()["item"]
    assert item["filename"] == "notes.txt"
    from app.core.config import get_settings

    stored = list((get_settings().uploads_dir / "documents").iterdir())
    assert all(p.parent == get_settings().uploads_dir / "documents" for p in stored)


def test_image_ids_cannot_reach_files(client):
    assert client.get("/api/images/..%2F..%2Fqasim_ai.db/file").status_code == 404


def test_upload_size_limit(client, monkeypatch):
    from app.core.config import get_settings

    monkeypatch.setattr(get_settings(), "max_document_mb", 0)
    r = client.post("/api/upload", files={"file": ("big.txt", b"a" * 10)}, data={"purpose": "document"})
    assert r.status_code == 413


# ------------------------------------------------------------------ documents (RAG)

def test_pdf_rag_with_page_numbers(client, samples):
    with open(samples / "solar.pdf", "rb") as f:
        doc = client.post("/api/upload", files={"file": ("solar.pdf", f)}, data={"purpose": "document"}).json()["item"]
    doc = wait_ready(client, doc["id"])
    assert doc["status"] == "ready" and doc["pages"] == 3 and doc["index_type"] == "vector"

    hits = client.post("/api/documents/query", json={"question": "inverter warranty years", "document_ids": [doc["id"]]}).json()["results"]
    assert hits[0]["page"] == 2

    res, events = stream_chat(client, message="What is the inverter warranty?", mode="documents", document_ids=[doc["id"]])
    sources = events[0][1]["sources"]
    assert sources and sources[0]["filename"] == "solar.pdf" and sources[0]["page"] == 2
    system = __import__("tests.fake_ollama", fromlist=["STATE"]).STATE["last_request"]["messages"][0]["content"]
    assert "Inverter warranty is five years".lower() in system.lower()

    # summary uses chunks from across the document
    _, ev = stream_chat(client, message="Summarize", mode="documents", document_ids=[doc["id"]], action="summarize")
    pages = {s["page"] for s in ev[0][1]["sources"]}
    assert pages == {1, 2, 3}


def test_keyword_search_without_embedding_model(client, samples, fake_models):
    fake_models("qwen2.5:3b")  # no embedding model installed
    with open(samples / "policy.docx", "rb") as f:
        doc = client.post("/api/upload", files={"file": ("policy.docx", f)}, data={"purpose": "document"}).json()["item"]
    doc = wait_ready(client, doc["id"])
    assert doc["status"] == "ready" and doc["index_type"] == "keyword"
    hits = client.post("/api/documents/query", json={"question": "annual leave days", "document_ids": [doc["id"]]}).json()["results"]
    assert hits and hits[0]["method"] == "keyword"


def test_scanned_pdf_reports_failure(client, samples):
    with open(samples / "scan.pdf", "rb") as f:
        doc = client.post("/api/upload", files={"file": ("scan.pdf", f)}, data={"purpose": "document"}).json()["item"]
    doc = wait_ready(client, doc["id"])
    assert doc["status"] == "failed" and "OCR" in doc["error"]


def test_attach_document_to_general_chat(client):
    r = client.post("/api/upload", files={"file": ("cv.txt", b"Muhammad Qasim knows FastAPI and React.")}, data={"purpose": "document"})
    doc = wait_ready(client, r.json()["item"]["id"])
    _, events = stream_chat(client, message="Which frameworks does he know?", mode="general", document_ids=[doc["id"]])
    assert events[0][1]["sources"][0]["filename"] == "cv.txt"


def test_delete_document(client):
    r = client.post("/api/upload", files={"file": ("tmp.txt", b"temporary")}, data={"purpose": "document"})
    did = r.json()["item"]["id"]
    wait_ready(client, did)
    assert client.delete(f"/api/documents/{did}").status_code == 204
    assert client.get(f"/api/documents/{did}").status_code == 404


# ------------------------------------------------------------------ data analysis

def test_dataset_profile_matches_pandas(client, samples):
    for name in ("marks.csv", "marks.xlsx"):
        with open(samples / name, "rb") as f:
            ds = client.post("/api/upload", files={"file": (name, f)}, data={"purpose": "dataset"}).json()["item"]
        data = client.post("/api/data/analyze", json={"dataset_id": ds["id"]}).json()
        df = pd.read_csv(samples / "marks.csv")
        p = data["profile"]
        assert p["rows"] == len(df) == 53
        assert p["duplicate_rows"] == int(df.duplicated().sum())
        marks = next(c for c in p["column_profiles"] if c["name"] == "marks")
        assert marks["missing"] == int(df["marks"].isna().sum()) == 8
        assert abs(marks["stats"]["mean"] - df["marks"].mean()) < 1e-6
        issues = " ".join(s["issue"] for s in data["suggestions"])
        assert "duplicate" in issues and "missing" in issues


def test_charts(client, samples):
    with open(samples / "marks.csv", "rb") as f:
        ds = client.post("/api/upload", files={"file": ("marks.csv", f)}, data={"purpose": "dataset"}).json()["item"]
    hist = client.post("/api/data/chart", json={"dataset_id": ds["id"], "kind": "histogram", "x": "marks"}).json()
    assert sum(b["value"] for b in hist["data"]) == 45  # 53 rows minus 8 missing
    bar = client.post("/api/data/chart", json={"dataset_id": ds["id"], "kind": "bar", "x": "city"}).json()
    assert sum(b["value"] for b in bar["data"]) == 53
    bad = client.post("/api/data/chart", json={"dataset_id": ds["id"], "kind": "bar", "x": "nope"})
    assert bad.status_code == 422


def test_data_chat_uses_real_profile(client, samples):
    with open(samples / "marks.csv", "rb") as f:
        ds = client.post("/api/upload", files={"file": ("marks.csv", f)}, data={"purpose": "dataset"}).json()["item"]
    _, events = stream_chat(client, message="How many rows?", mode="data", dataset_id=ds["id"])
    text = "".join(d["content"] for k, d in events if k == "token")
    assert "The dataset has 53 rows" in text


def test_bad_dataset(client):
    r = client.post("/api/upload", files={"file": ("x.xlsx", b"PK\x03\x04garbage")}, data={"purpose": "dataset"})
    assert r.status_code == 400


# ------------------------------------------------------------------ images

def test_image_needs_vision_model(client, samples, fake_models):
    fake_models("qwen2.5:3b", "nomic-embed-text:latest")
    with open(samples / "photo.png", "rb") as f:
        img = client.post("/api/upload", files={"file": ("photo.png", f)}, data={"purpose": "image"}).json()["item"]
    assert max(img["width"], img["height"]) <= 1280  # resized for faster CPU inference
    r = client.post("/api/chat/stream", json={"message": "what is this", "mode": "image", "image_ids": [img["id"]]})
    assert r.status_code == 409 and r.json()["error"]["code"] == "vision_unavailable"
    # a text model chosen explicitly is refused for images
    r = client.post("/api/chat/stream", json={"message": "what is this", "mode": "image", "image_ids": [img["id"]], "model": "qwen2.5:3b"})
    assert r.json()["error"]["code"] == "vision_unavailable"

    fake_models("qwen2.5:3b", "moondream:latest")
    _, events = stream_chat(client, message="what is this", mode="image", image_ids=[img["id"]])
    assert events[0][1]["model"] == "moondream:latest"
    assert "I received 1 image" in "".join(d["content"] for k, d in events if k == "token")
    assert client.post("/api/image/analyze", json={"image_id": img["id"]}).json()["model"] == "moondream:latest"


def test_invalid_image_rejected(client):
    r = client.post("/api/upload", files={"file": ("x.png", b"not an image")}, data={"purpose": "image"})
    assert r.status_code == 400


# ------------------------------------------------------------------ settings and model downloads

def test_settings_validation(client):
    r = client.post("/api/settings", json={"ollama_url": "http://example.com:11434"})
    assert r.status_code == 422
    r = client.post("/api/settings", json={"temperature": 5})
    assert r.status_code == 422
    ok = client.post("/api/settings", json={"temperature": 0.3, "max_tokens": 256}).json()
    assert ok["temperature"] == 0.3 and ok["max_tokens"] == 256
    stream_chat(client, message="check options")
    opts = __import__("tests.fake_ollama", fromlist=["STATE"]).STATE["last_request"]["options"]
    assert opts["temperature"] == 0.3 and opts["num_predict"] == 256 and opts["num_ctx"] == 4096
    client.post("/api/settings/reset")


def test_pull_requires_confirmation_and_skips_installed(client, fake_models):
    fake_models("qwen2.5:3b")
    assert client.post("/api/models/pull", json={"name": "moondream"}).status_code == 428
    assert client.post("/api/models/pull", json={"name": "qwen2.5:3b", "confirm": True}).status_code == 409
    r = client.post("/api/models/pull", json={"name": "moondream", "confirm": True})
    assert r.status_code == 200 and "event: done" in r.text
    names = [m["name"] for m in client.get("/api/models?refresh=true").json()["models"]]
    assert "moondream:latest" in names
    assert client.post("/api/models/pull", json={"name": "bad name; rm", "confirm": True}).status_code == 422


# ------------------------------------------------------------------ AI tools

def test_tools(client):
    tools = client.get("/api/tools").json()
    assert {t["id"] for t in tools} >= {"email", "summarize", "translate", "explain_code"}
    r = client.post("/api/tools/run", json={"tool": "email", "input": "tell Ali it is done", "options": {"tone": "friendly"}})
    assert r.status_code == 200 and "event: done" in r.text
    # code explainer falls back to the general model when the coder is missing
    r = client.post("/api/tools/run", json={"tool": "explain_code", "input": "print(1)"})
    assert r.status_code == 200 and '"model": "qwen2.5:3b"' in r.text
    assert client.post("/api/tools/run", json={"tool": "email", "input": "x", "options": {"tone": "rude"}}).status_code == 422
    assert client.post("/api/tools/run", json={"tool": "hack", "input": "x"}).status_code == 404


def test_cors_only_local_frontend(client):
    r = client.options("/api/health", headers={"Origin": "http://evil.example", "Access-Control-Request-Method": "GET"})
    assert "access-control-allow-origin" not in r.headers
    r = client.options("/api/health", headers={"Origin": "http://localhost:5173", "Access-Control-Request-Method": "GET"})
    assert r.headers.get("access-control-allow-origin") == "http://localhost:5173"
