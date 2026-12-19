from urllib.parse import urlparse

from typing import Literal

from pydantic import BaseModel, Field, field_validator

LOCAL_HOSTS = {"localhost", "127.0.0.1", "::1", "[::1]"}


class AppSettings(BaseModel):
    ollama_url: str = "http://localhost:11434"
    general_model: str = "qwen2.5:3b"
    coding_model: str = "qwen2.5-coder:3b"
    vision_model: str = ""
    embedding_model: str = "nomic-embed-text"
    temperature: float = Field(0.7, ge=0.0, le=2.0)
    max_tokens: int = Field(1024, ge=64, le=8192, description="Maximum length of one answer, in tokens")
    context_length: int = Field(4096, ge=1024, le=32768, description="Tokens the model can see at once")
    keep_alive: str = Field("5m", description="How long Ollama keeps a model in memory after use")
    history_messages: int = Field(20, ge=2, le=100, description="Earlier messages sent with each question")
    voice_model: Literal["base", "small"] = Field("base", description="Whisper model for voice input")
    voice_language: Literal["auto", "en", "ur"] = Field("auto", description="Language you speak in")

    @field_validator("ollama_url")
    @classmethod
    def _check_url(cls, v: str) -> str:
        v = v.strip().rstrip("/")
        parsed = urlparse(v)
        if parsed.scheme not in ("http", "https") or not parsed.hostname:
            raise ValueError("Ollama URL must look like http://localhost:11434")
        return v

    @field_validator("keep_alive")
    @classmethod
    def _check_keep_alive(cls, v: str) -> str:
        v = v.strip()
        import re

        if not re.fullmatch(r"-?\d+(s|m|h)?", v):
            raise ValueError("Keep alive must look like 5m, 30s, 1h or 0")
        return v

    @field_validator("general_model", "coding_model", "vision_model", "embedding_model")
    @classmethod
    def _check_model(cls, v: str) -> str:
        import re

        v = v.strip()
        if v and not re.fullmatch(r"[A-Za-z0-9._:/\-]{1,120}", v):
            raise ValueError("Model names can only contain letters, numbers and . _ : / -")
        return v


class SettingsUpdate(BaseModel):
    ollama_url: str | None = None
    general_model: str | None = None
    coding_model: str | None = None
    vision_model: str | None = None
    embedding_model: str | None = None
    temperature: float | None = None
    max_tokens: int | None = None
    context_length: int | None = None
    keep_alive: str | None = None
    history_messages: int | None = None
    voice_model: Literal["base", "small"] | None = None
    voice_language: Literal["auto", "en", "ur"] | None = None


def is_local_url(url: str) -> bool:
    host = (urlparse(url).hostname or "").lower()
    return host in LOCAL_HOSTS
