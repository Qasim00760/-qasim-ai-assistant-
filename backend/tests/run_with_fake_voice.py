"""Test helper: run the backend with a fake Whisper model (the real one cannot be downloaded in CI).

    python -m tests.run_with_fake_voice
"""

from types import SimpleNamespace

import uvicorn

from app.main import app
from app.services import voice


class _FakeWhisper:
    def transcribe(self, audio, **_kw):
        seconds = len(audio) / 16000
        text = f"Python kya hai? ({seconds:.1f} seconds recorded)"
        return iter([SimpleNamespace(text=text)]), SimpleNamespace(language="ur", duration=seconds)


voice.is_downloaded = lambda size: True
voice._get_model = lambda size: _FakeWhisper()

if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=8000, log_level="warning")
