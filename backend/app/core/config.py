"""Application configuration.

Values come from environment variables (or a .env file in the project root).
Everything has a safe local default, so the app runs without any .env file.
"""

import os
from functools import lru_cache
from pathlib import Path

from pydantic import AliasChoices, Field, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

# backend/app/core/config.py -> project root is three levels up from backend/
BACKEND_DIR = Path(__file__).resolve().parents[2]
PROJECT_ROOT = BACKEND_DIR.parent

# On Vercel only /tmp can be written, and it is wiped often. Real data lives in the database there.
ON_VERCEL = bool(os.environ.get("VERCEL"))
DEFAULT_DATA_DIR = Path("/tmp/qasim-data") if ON_VERCEL else PROJECT_ROOT / "data"


def _env(*names: str) -> AliasChoices:
    return AliasChoices(*names)


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(PROJECT_ROOT / ".env"),
        env_prefix="QASIM_",
        extra="ignore",
    )

    app_name: str = "Qasim AI Assistant"
    app_version: str = "1.0.0"

    # Network: the API only listens on this machine by default.
    host: str = "127.0.0.1"
    port: int = 8000
    frontend_origins: str = "http://localhost:5173,http://127.0.0.1:5173"

    # Local storage
    data_dir: Path = DEFAULT_DATA_DIR

    # Database: empty = SQLite file in data_dir (laptop). Set a Postgres URL (Supabase, Neon) for the live site.
    database_url: str = Field("", validation_alias=_env("DATABASE_URL", "POSTGRES_URL", "QASIM_DATABASE_URL"))
    table_prefix: str | None = None  # None = "qa_" on Postgres (so a shared Supabase project stays tidy), "" on SQLite

    # AI provider: "ollama" (local), "groq" (free cloud API) or "auto" (groq when a Groq key is set)
    provider: str = "auto"
    groq_api_key: str = Field("", validation_alias=_env("GROQ_API_KEY", "QASIM_GROQ_API_KEY"))
    groq_base_url: str = "https://api.groq.com/openai/v1"
    groq_general_model: str = "openai/gpt-oss-120b"
    groq_coding_model: str = "openai/gpt-oss-120b"
    groq_vision_model: str = "qwen/qwen3.8-27b"
    groq_voice_model: str = "whisper-large-v3-turbo"
    groq_timeout: float = 120.0

    # Web search (optional). Free key from app.tavily.com
    tavily_api_key: str = Field("", validation_alias=_env("TAVILY_API_KEY", "QASIM_TAVILY_API_KEY"))

    # Password for the live site. Empty = no login (fine on your own laptop).
    app_password: str = Field("", validation_alias=_env("APP_PASSWORD", "QASIM_APP_PASSWORD"))
    secret_key: str = Field("", validation_alias=_env("SECRET_KEY", "QASIM_SECRET_KEY"))
    session_days: int = 30

    # Ollama
    ollama_url: str = "http://localhost:11434"
    allow_remote_ollama: bool = False
    ollama_connect_timeout: float = 5.0
    ollama_read_timeout: float = 600.0  # CPU generation can be slow

    # Default models (can be changed later on the Settings page)
    general_model: str = "qwen2.5:3b"
    coding_model: str = "qwen2.5-coder:3b"
    vision_model: str = ""  # empty = pick the first installed vision model
    embedding_model: str = "nomic-embed-text"

    # Upload limits in megabytes
    max_document_mb: int = 25
    max_dataset_mb: int = 25
    max_image_mb: int = 10

    log_level: str = "INFO"

    @field_validator("database_url", "groq_api_key", "tavily_api_key", mode="before")
    @classmethod
    def _clean(cls, v):
        # Values pasted into a dashboard often carry spaces, a new line or quotes around them
        if isinstance(v, str):
            v = v.strip()
            if len(v) >= 2 and v[0] == v[-1] and v[0] in "\"'":
                v = v[1:-1].strip()
        return v

    @model_validator(mode="after")
    def _find_postgres(self):
        """If DATABASE_URL is not a Postgres link (for example the Supabase https address was pasted),
        use another Postgres link that the hosting platform added, such as Neon's POSTGRES_URL."""
        if self.uses_postgres:
            return self
        found = []
        for name, value in os.environ.items():
            v = (value or "").strip().strip("\"'").strip()
            if v.startswith(("postgres://", "postgresql://")):
                upper = name.upper()
                direct = "UNPOOLED" in upper or "NON_POOLING" in upper
                preferred = upper.endswith("DATABASE_URL") or upper.endswith("POSTGRES_URL")
                found.append((direct, not preferred, name, v))
        if found:
            found.sort()
            self.database_url = found[0][3]
        return self

    @property
    def active_provider(self) -> str:
        p = (self.provider or "auto").strip().lower()
        if p == "auto":
            return "groq" if (self.groq_api_key or ON_VERCEL) else "ollama"
        return p

    @property
    def is_cloud(self) -> bool:
        return self.active_provider == "groq"

    @property
    def uses_postgres(self) -> bool:
        return self.database_url.strip().startswith(("postgres://", "postgresql://", "postgresql+psycopg://"))

    @property
    def tables(self) -> str:
        if self.table_prefix is not None:
            return self.table_prefix
        return "qa_" if self.uses_postgres else ""

    @property
    def files_in_db(self) -> bool:
        """Keep uploaded files inside the database when the disk is not permanent (live site)."""
        return self.uses_postgres or ON_VERCEL

    @property
    def upload_cap_mb(self) -> int | None:
        # Vercel refuses request bodies over 4.5 MB
        return 4 if ON_VERCEL else None

    @property
    def database_path(self) -> Path:
        return self.data_dir / "qasim_ai.db"

    @property
    def uploads_dir(self) -> Path:
        return self.data_dir / "uploads"

    @property
    def logs_dir(self) -> Path:
        return self.data_dir / "logs"

    @property
    def cors_origins(self) -> list[str]:
        return [o.strip() for o in self.frontend_origins.split(",") if o.strip()]

    def ensure_dirs(self) -> None:
        for sub in ("documents", "datasets", "images"):
            (self.uploads_dir / sub).mkdir(parents=True, exist_ok=True)
        self.logs_dir.mkdir(parents=True, exist_ok=True)


@lru_cache
def get_settings() -> Settings:
    return Settings()
