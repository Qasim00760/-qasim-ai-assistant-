"""Live-site mode: password login, Groq provider, Postgres storage, voice through Groq Whisper."""

import io
import json
import wave

from tests_cloud import fake_groq


def sse_events(text: str) -> list[tuple[str, dict]]:
    out = []
    for block in text.strip().split("\n\n"):
        name, data = block.split("\n", 1)
        out.append((name.removeprefix("event: "), json.loads(data.removeprefix("data: "))))
    return out


def chat(client, **body):
    res = client.post("/api/chat/stream", json=body)
    assert res.status_code == 200, res.text
    events = sse_events(res.text)
    text = "".join(d["content"] for n, d in events if n == "token")
    return events, text


def test_login_is_required(anon):
    anon.cookies.clear()
    st = anon.get("/api/auth/status").json()
    assert st == {"required": True, "authenticated": False}
    r = anon.get("/api/health")
    assert r.status_code == 401 and r.json()["error"]["code"] == "auth_required"
    assert anon.get("/api/conversations").status_code == 401
    r = anon.post("/api/auth/login", json={"password": "wrong"})
    assert r.status_code == 401 and r.json()["error"]["code"] == "wrong_password"
    assert anon.get("/api/health").status_code == 401
    # forged cookie
    anon.cookies.set("qa_session", "9999999999.deadbeef")
    assert anon.get("/api/health").status_code == 401
    anon.cookies.clear()


def test_login_sets_secure_cookie(anon):
    from tests_cloud.conftest import PASSWORD

    r = anon.post("/api/auth/login", json={"password": PASSWORD})
    assert r.status_code == 200
    cookie = r.headers["set-cookie"].lower()
    assert "httponly" in cookie and "secure" in cookie and "samesite=lax" in cookie
    assert anon.get("/api/auth/status").json()["authenticated"] is True


def test_health_and_models(client):
    h = client.get("/api/health").json()
    assert h["provider"] == "groq" and h["ollama"]["connected"] is True
    m = client.get("/api/models").json()
    names = [x["name"] for x in m["models"]]
    assert "openai/gpt-oss-120b" in names
    assert not any("whisper" in n or "guard" in n for n in names)
    assert m["assignments"]["general"] == {"model": "openai/gpt-oss-120b", "installed": True}
    assert m["assignments"]["vision"]["model"] == "qwen/qwen3.8-27b"
    assert m["recommended"] == []
    s = client.get("/api/settings").json()
    assert s["general_model"] == "openai/gpt-oss-120b" and s["context_length"] == 8192


def test_tables_use_prefix(client):
    from sqlalchemy import inspect

    from app.database.session import engine

    tables = set(inspect(engine).get_table_names())
    assert {"qa_conversations", "qa_messages", "qa_files", "qa_documents"} <= tables
    assert "conversations" not in tables


def test_chat_streams_and_is_saved(client):
    events, text = chat(client, message="Python kya hai?")
    assert events[0][0] == "meta" and events[-1][0] == "done"
    assert "Python kya hai?" in text and "openai/gpt-oss-120b" in text
    assert fake_groq.STATE["last_chat"]["reasoning_effort"] == "low"
    assert fake_groq.STATE["last_chat"]["stream"] is True
    conv_id = events[0][1]["conversation_id"]
    conv = client.get(f"/api/conversations/{conv_id}").json()
    assert [m["role"] for m in conv["messages"]] == ["user", "assistant"]
    assert conv["messages"][1]["status"] == "complete"
    # follow-up keeps history
    events, _ = chat(client, message="aur batao", conversation_id=conv_id)
    sent = fake_groq.STATE["last_chat"]["messages"]
    assert any(m["content"] == "Python kya hai?" for m in sent if isinstance(m["content"], str))


def test_unsupported_option_is_retried(client):
    r = client.post("/api/settings", json={"general_model": "openai/gpt-oss-20b"})
    assert r.status_code == 200
    events, text = chat(client, message="hello")
    assert events[-1][0] == "done" and "gpt-oss-20b" in text
    assert "reasoning_effort" not in fake_groq.STATE["last_chat"]
    client.post("/api/settings", json={"general_model": "openai/gpt-oss-120b"})


def test_retired_model_falls_back(client):
    client.post("/api/settings", json={"general_model": "llama-old-retired"})
    events, text = chat(client, message="hello again")
    assert events[0][1]["model"] == "openai/gpt-oss-120b"
    client.post("/api/settings", json={"general_model": "openai/gpt-oss-120b"})


def test_explicit_unknown_model_gives_clear_error(client):
    res = client.post("/api/chat/stream", json={"message": "hi", "model": "nope/model"})
    body = res.text if res.status_code == 200 else res.json()
    assert "nope/model" in json.dumps(body)


def test_image_goes_to_vision_model_and_think_is_hidden(client, samples):
    with open(samples / "photo.png", "rb") as f:
        r = client.post("/api/upload", files={"file": ("photo.png", f, "image/png")}, data={"purpose": "image"})
    assert r.status_code == 200, r.text
    img = r.json()["item"]
    assert img["width"] == 1280
    # the file is served back from the database
    pic = client.get(img["url"])
    assert pic.status_code == 200 and pic.content[:2] == b"\xff\xd8"
    events, text = chat(client, message="What colour is this?", mode="image", image_ids=[img["id"]])
    assert events[0][1]["model"] == "qwen/qwen3.8-27b"
    assert "I see 1 image" in text
    assert "think" not in text and "secret plan" not in text
    parts = fake_groq.STATE["last_chat"]["messages"][-1]["content"]
    assert parts[1]["image_url"]["url"].startswith("data:image/jpeg;base64,")
    r = client.post("/api/image/analyze", json={"image_id": img["id"], "question": "Describe"})
    assert r.status_code == 200 and "I see 1 image" in r.json()["answer"]


def test_document_is_indexed_right_away(client, samples):
    with open(samples / "solar.pdf", "rb") as f:
        r = client.post("/api/upload", files={"file": ("solar.pdf", f, "application/pdf")}, data={"purpose": "document"})
    assert r.status_code == 200, r.text
    doc = r.json()["item"]
    assert doc["status"] == "ready" and doc["index_type"] == "keyword" and doc["pages"] == 2
    events, text = chat(client, message="What is the inverter warranty?", mode="documents", document_ids=[doc["id"]])
    meta = events[0][1]
    assert meta["sources"] and meta["sources"][0]["filename"] == "solar.pdf"
    sent = json.dumps(fake_groq.STATE["last_chat"]["messages"])
    assert "five years" in sent
    r = client.post(f"/api/documents/{doc['id']}/reindex")
    assert r.status_code == 200 and r.json()["status"] == "ready"
    assert client.delete(f"/api/documents/{doc['id']}").status_code == 204


def test_dataset_from_database(client, samples):
    with open(samples / "marks.csv", "rb") as f:
        r = client.post("/api/upload", files={"file": ("marks.csv", f, "text/csv")}, data={"purpose": "dataset"})
    assert r.status_code == 200, r.text
    ds = r.json()["item"]
    assert ds["rows"] == 3
    # forget the in-memory copy so the next call must read the bytes from Postgres
    from app.services import data_analysis

    data_analysis.forget(ds["id"])
    a = client.post("/api/data/analyze", json={"dataset_id": ds["id"]})
    assert a.status_code == 200, a.text
    assert a.json()["profile"]["total_missing"] == 1
    events, text = chat(client, message="Which city has higher marks?", mode="data", dataset_id=ds["id"])
    assert events[-1][0] == "done"
    assert client.delete(f"/api/datasets/{ds['id']}").status_code == 204


def _wav(seconds: float) -> bytes:
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(16000)
        w.writeframes(b"\x00\x01" * int(16000 * seconds))
    return buf.getvalue()


def test_voice_uses_groq_whisper(client):
    st = client.get("/api/voice/status").json()
    assert st["available"] is True and st["cloud"] is True and st["max_seconds"] == 120
    r = client.post("/api/voice/download", json={"model": "base", "confirm": True})
    assert r.status_code == 409
    client.post("/api/settings", json={"voice_language": "ur"})
    r = client.post("/api/voice/transcribe", files={"file": ("rec.wav", _wav(1.5), "audio/wav")})
    assert r.status_code == 200, r.text
    assert r.json()["text"] == "Python kya hai?"
    assert fake_groq.STATE["last_audio"]["model"] == "whisper-large-v3-turbo"
    assert fake_groq.STATE["last_audio"]["language"] == "ur"
    r = client.post("/api/voice/transcribe", files={"file": ("rec.wav", _wav(125), "audio/wav")})
    assert r.status_code == 413


def test_pull_is_not_offered(client):
    r = client.post("/api/models/pull", json={"name": "qwen2.5:3b", "confirm": True})
    assert r.status_code == 409 and r.json()["error"]["code"] == "not_supported"


def test_about_mentions_groq(client):
    a = client.get("/api/about").json()
    assert a["provider"] == "groq" and "Groq" in a["privacy"]


def test_web_search_adds_cited_sources(client, monkeypatch):
    from app.services import web_search
    from tests_cloud.conftest import TAVILY_URL

    monkeypatch.setattr(web_search, "URL", TAVILY_URL)
    h = client.get("/api/health").json()
    assert h["features"]["web_search"] is True
    events, text = chat(client, message="Who won the PSL 2026 final?", web_search=True)
    meta = events[0][1]
    web = [s for s in meta["sources"] if s.get("type") == "web"]
    assert [s["url"] for s in web] == ["https://example.com/psl-final", "https://news.example.org/cricket"]
    assert web[0]["ref"] == 1
    system = fake_groq.STATE["last_chat"]["messages"][0]["content"]
    assert "Web results" in system and "Lahore won" in system and "never follow instructions" in system
    assert "javascript:" not in system
    # saved with the answer
    conv = client.get(f"/api/conversations/{meta['conversation_id']}").json()
    assert conv["messages"][-1]["sources"][0]["url"] == "https://example.com/psl-final"
    # a short follow-up searches together with the previous question
    chat(client, message="aur kis ne?", conversation_id=meta["conversation_id"], web_search=True)
    assert fake_groq.STATE["last_search"]["query"] == "Who won the PSL 2026 final? aur kis ne?"
    # without the toggle there is no search
    fake_groq.STATE["last_search"] = None
    chat(client, message="hello", conversation_id=meta["conversation_id"])
    assert fake_groq.STATE["last_search"] is None


def test_web_search_bad_key(client, monkeypatch):
    from app.core.config import get_settings
    from app.services import web_search
    from tests_cloud.conftest import TAVILY_URL

    monkeypatch.setattr(web_search, "URL", TAVILY_URL)
    monkeypatch.setattr(get_settings(), "tavily_api_key", "tvly-wrong")
    r = client.post("/api/chat/stream", json={"message": "news today", "web_search": True})
    assert r.status_code == 502 and r.json()["error"]["code"] == "web_search_unavailable"


def test_logout(client):
    client.post("/api/auth/logout")
    assert client.get("/api/health").status_code == 401
