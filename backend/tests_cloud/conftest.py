"""Live-site mode tests: Groq (faked), Postgres, password login, files kept in the database.

Needs a Postgres server. Set TEST_PG_URL (default postgresql://qa@127.0.0.1:55432/postgres).
Run from the backend folder:  python -m pytest tests_cloud
"""

import os
import socket
import sys
import tempfile
import threading
import time
import uuid
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

ADMIN_URL = os.environ.get("TEST_PG_URL", "postgresql://qa@127.0.0.1:55432/postgres")
DB_NAME = f"qasim_test_{uuid.uuid4().hex[:8]}"

try:
    import psycopg

    with psycopg.connect(ADMIN_URL, autocommit=True, connect_timeout=3) as conn:
        conn.execute(f'CREATE DATABASE "{DB_NAME}"')
    PG_OK = True
except Exception as exc:  # pragma: no cover
    PG_OK = False
    PG_ERROR = str(exc)


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


PORT = _free_port()
PASSWORD = "test-password-123"
os.environ["QASIM_DATA_DIR"] = tempfile.mkdtemp(prefix="qasim-cloud-")
os.environ["DATABASE_URL"] = ADMIN_URL.rsplit("/", 1)[0] + f"/{DB_NAME}"
os.environ["GROQ_API_KEY"] = "test-key"
os.environ["QASIM_GROQ_BASE_URL"] = f"http://127.0.0.1:{PORT}/openai/v1"
os.environ["APP_PASSWORD"] = PASSWORD
os.environ["TAVILY_API_KEY"] = "tvly-test"
TAVILY_URL = f"http://127.0.0.1:{PORT}/tavily/search"

import uvicorn  # noqa: E402

from tests_cloud import fake_groq  # noqa: E402

_server = uvicorn.Server(uvicorn.Config(fake_groq.app, host="127.0.0.1", port=PORT, log_level="warning"))
threading.Thread(target=_server.run, daemon=True).start()
for _ in range(100):
    try:
        socket.create_connection(("127.0.0.1", PORT), timeout=0.1).close()
        break
    except OSError:
        time.sleep(0.05)


def pytest_collection_modifyitems(config, items):
    if not PG_OK:
        skip = pytest.mark.skip(reason=f"Postgres not reachable: {PG_ERROR}")
        for item in items:
            item.add_marker(skip)


def pytest_sessionfinish(session, exitstatus):
    if not PG_OK:
        return
    try:
        from app.database.session import engine

        engine.dispose()
        with psycopg.connect(ADMIN_URL, autocommit=True) as conn:
            conn.execute(f'DROP DATABASE IF EXISTS "{DB_NAME}" WITH (FORCE)')
    except Exception:
        pass


@pytest.fixture(scope="session")
def anon():
    from fastapi.testclient import TestClient

    from app.main import app

    with TestClient(app, base_url="https://testserver") as c:
        yield c


@pytest.fixture(scope="session")
def client(anon):
    r = anon.post("/api/auth/login", json={"password": PASSWORD})
    assert r.status_code == 200, r.text
    return anon


@pytest.fixture(scope="session")
def samples():
    import pandas as pd
    import pymupdf
    from PIL import Image

    d = Path(tempfile.mkdtemp(prefix="qasim-cloud-samples-"))
    pdf = pymupdf.open()
    for text in ["Solar panels lose efficiency when dust collects on them.", "The inverter warranty is five years."]:
        pdf.new_page().insert_textbox(pymupdf.Rect(72, 72, 520, 700), text)
    pdf.save(d / "solar.pdf")
    pd.DataFrame({"city": ["Karak", "Peshawar", "Karak"], "marks": [55.0, None, 71.5]}).to_csv(d / "marks.csv", index=False)
    Image.new("RGB", (2000, 1200), (200, 30, 30)).save(d / "photo.png")
    return d
