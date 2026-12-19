"""Voice input API. The real Whisper model cannot be downloaded in the test environment,
so the model object is replaced by a small fake; WAV decoding and the API are real."""

import io
import wave
from types import SimpleNamespace

import numpy as np


def make_wav(seconds=1.0, rate=16000, channels=1) -> bytes:
    t = np.linspace(0, seconds, int(rate * seconds), endpoint=False)
    tone = (np.sin(2 * np.pi * 440 * t) * 8000).astype("<i2")
    if channels == 2:
        tone = np.repeat(tone, 2)
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(channels)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(tone.tobytes())
    return buf.getvalue()


def test_status_reports_package_and_model(client):
    data = client.get("/api/voice/status").json()
    assert data["available"] is True
    assert data["model"] == "base" and data["model_downloaded"] is False
    assert set(data["models"]) == {"base", "small"}


def test_download_needs_confirmation(client):
    assert client.post("/api/voice/download", json={"model": "base"}).status_code == 428
    assert client.post("/api/voice/download", json={"model": "huge", "confirm": True}).status_code == 422


def test_transcribe_without_model_explains(client):
    r = client.post("/api/voice/transcribe", files={"file": ("rec.wav", make_wav(), "audio/wav")})
    assert r.status_code == 409 and r.json()["error"]["code"] == "voice_model_missing"


def test_transcribe_with_model(client, monkeypatch):
    from app.services import voice

    seen = {}

    class FakeModel:
        def transcribe(self, audio, language=None, **kw):
            seen["samples"], seen["language"] = len(audio), language
            return iter([SimpleNamespace(text=" Python kya hai? "), SimpleNamespace(text="Batao.")]), SimpleNamespace(language="ur", duration=2.0)

    monkeypatch.setattr(voice, "is_downloaded", lambda size: True)
    monkeypatch.setattr(voice, "_get_model", lambda size: FakeModel())
    # stereo 44.1 kHz input is converted to mono 16 kHz
    r = client.post("/api/voice/transcribe", files={"file": ("rec.wav", make_wav(2.0, 44100, 2), "audio/wav")})
    assert r.status_code == 200, r.text
    assert r.json()["text"] == "Python kya hai? Batao."
    assert abs(seen["samples"] - 32000) <= 2 and seen["language"] is None

    client.post("/api/settings", json={"voice_language": "ur"})
    client.post("/api/voice/transcribe", files={"file": ("rec.wav", make_wav(1.0), "audio/wav")})
    assert seen["language"] == "ur"
    client.post("/api/settings/reset")


def test_bad_recordings(client, monkeypatch):
    from app.services import voice

    monkeypatch.setattr(voice, "is_downloaded", lambda size: True)
    assert client.post("/api/voice/transcribe", files={"file": ("a.wav", b"not audio")}).status_code == 400
    r = client.post("/api/voice/transcribe", files={"file": ("a.wav", make_wav(0.1))})
    assert r.status_code == 422 and r.json()["error"]["code"] == "too_short"


def test_voice_settings_validation(client):
    assert client.post("/api/settings", json={"voice_model": "large"}).status_code == 422
    assert client.post("/api/settings", json={"voice_model": "small"}).json()["voice_model"] == "small"
    client.post("/api/settings/reset")
