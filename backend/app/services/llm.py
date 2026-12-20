"""Picks the AI provider: local Ollama on a laptop, or Groq on the live site."""

from types import ModuleType

from app.core.config import get_settings


def provider() -> ModuleType:
    if get_settings().active_provider == "groq":
        from app.services import groq

        return groq
    from app.services import ollama

    return ollama


def is_cloud() -> bool:
    return get_settings().active_provider == "groq"


def __getattr__(name: str):
    # llm.chat_stream(...) -> provider().chat_stream(...)
    return getattr(provider(), name)
