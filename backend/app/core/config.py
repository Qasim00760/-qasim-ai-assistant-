"""Application configuration.

Values come from environment variables (or a .env file in the project root).
Everything has a safe local default, so the app runs without any .env file.
"""

from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

# backend/app/core/config.py -> project root is three levels up from backend/
BACKEND_DIR = Path(__file__).resolve().parents[2]
PROJECT_ROOT = BACKEND_DIR.parent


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
    data_dir: Path = PROJECT_ROOT / "data"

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
