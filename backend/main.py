"""Start the backend with: python main.py  (same as uvicorn app.main:app on 127.0.0.1:8000)."""

import uvicorn

from app.core.config import get_settings

if __name__ == "__main__":
    cfg = get_settings()
    uvicorn.run("app.main:app", host=cfg.host, port=cfg.port, log_level="info")
