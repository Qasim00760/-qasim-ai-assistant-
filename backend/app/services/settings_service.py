"""Settings stored in SQLite, with defaults taken from the environment."""

from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.errors import AppError
from app.models import Setting
from app.schemas.settings import AppSettings, SettingsUpdate, is_local_url

_KEY = "app"


def _defaults() -> AppSettings:
    env = get_settings()
    if env.active_provider == "groq":
        return AppSettings(
            ollama_url=env.ollama_url,
            general_model=env.groq_general_model,
            coding_model=env.groq_coding_model,
            vision_model=env.groq_vision_model,
            embedding_model="",
            max_tokens=2048,
            context_length=8192,  # the free Groq plan limits tokens per minute, so keep prompts modest
            history_messages=30,
        )
    return AppSettings(
        ollama_url=env.ollama_url,
        general_model=env.general_model,
        coding_model=env.coding_model,
        vision_model=env.vision_model,
        embedding_model=env.embedding_model,
    )


def load_settings(db: Session) -> AppSettings:
    row = db.get(Setting, _KEY)
    base = _defaults().model_dump()
    if row and isinstance(row.value, dict):
        base.update({k: v for k, v in row.value.items() if k in base})
    try:
        return AppSettings(**base)
    except Exception:
        return _defaults()


def update_settings(db: Session, update: SettingsUpdate) -> AppSettings:
    current = load_settings(db).model_dump()
    changes = update.model_dump(exclude_none=True)
    current.update(changes)
    try:
        new = AppSettings(**current)
    except Exception as exc:  # pydantic validation error -> friendly message
        msg = str(exc)
        if hasattr(exc, "errors"):
            msg = "; ".join(e.get("msg", "") for e in exc.errors())  # type: ignore[attr-defined]
        raise AppError(msg, code="invalid_settings", status_code=422) from exc

    if get_settings().active_provider == "ollama" and not get_settings().allow_remote_ollama and not is_local_url(new.ollama_url):
        raise AppError(
            "For privacy, Ollama must run on this computer (localhost). "
            "Set QASIM_ALLOW_REMOTE_OLLAMA=true in .env to allow another address.",
            code="invalid_settings",
            status_code=422,
        )

    row = db.get(Setting, _KEY)
    if row is None:
        row = Setting(key=_KEY, value=new.model_dump())
        db.add(row)
    else:
        row.value = new.model_dump()
    db.commit()
    return new


def reset_settings(db: Session) -> AppSettings:
    row = db.get(Setting, _KEY)
    if row is not None:
        db.delete(row)
        db.commit()
    return _defaults()
