import logging
from logging.handlers import RotatingFileHandler

from app.core.config import ON_VERCEL, get_settings


def setup_logging() -> None:
    settings = get_settings()
    settings.ensure_dirs()
    fmt = logging.Formatter("%(asctime)s %(levelname)s [%(name)s] %(message)s")

    root = logging.getLogger()
    root.setLevel(settings.log_level.upper())
    if not ON_VERCEL and not any(isinstance(h, RotatingFileHandler) for h in root.handlers):
        file_handler = RotatingFileHandler(
            settings.logs_dir / "backend.log", maxBytes=2_000_000, backupCount=3, encoding="utf-8"
        )
        file_handler.setFormatter(fmt)
        root.addHandler(file_handler)
    if not any(type(h) is logging.StreamHandler for h in root.handlers):
        console = logging.StreamHandler()
        console.setFormatter(fmt)
        root.addHandler(console)
