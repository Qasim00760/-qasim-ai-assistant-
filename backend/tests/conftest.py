"""Test setup: a temporary data folder and the fake Ollama server on a free port."""

import os
import socket
import sys
import tempfile
import threading
import time
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


PORT = _free_port()
DATA = tempfile.mkdtemp(prefix="qasim-test-")
os.environ["QASIM_DATA_DIR"] = DATA
os.environ["QASIM_OLLAMA_URL"] = f"http://127.0.0.1:{PORT}"
os.environ["FAKE_TOKEN_DELAY"] = "0"

import uvicorn  # noqa: E402

from tests import fake_ollama  # noqa: E402

_server = uvicorn.Server(uvicorn.Config(fake_ollama.app, host="127.0.0.1", port=PORT, log_level="warning"))
threading.Thread(target=_server.run, daemon=True).start()
for _ in range(100):
    try:
        socket.create_connection(("127.0.0.1", PORT), timeout=0.1).close()
        break
    except OSError:
        time.sleep(0.05)


@pytest.fixture(scope="session")
def client():
    from fastapi.testclient import TestClient

    from app.main import app

    with TestClient(app) as c:
        yield c


@pytest.fixture()
def fake_models():
    """Set which models the fake Ollama reports, and restore afterwards."""
    from app.services import models_service, ollama

    original = list(fake_ollama.MODELS)

    def set_models(*names):
        fake_ollama.MODELS[:] = list(names)
        models_service.invalidate_inventory()
        ollama.clear_show_cache()

    yield set_models
    set_models(*original)


SAMPLES = Path(DATA) / "samples"


@pytest.fixture(scope="session")
def samples():
    import docx
    import numpy as np
    import pandas as pd
    import pymupdf
    from PIL import Image

    SAMPLES.mkdir(exist_ok=True)
    pdf = pymupdf.open()
    pages = [
        "Solar panels lose efficiency when dust collects on them. Cleaning every two weeks restores output.",
        "The inverter converts DC power into AC power. The inverter warranty is five years.",
        "Tubewell pumps need about 7.5 kilowatt of power during the day.",
    ]
    for text in pages:
        pdf.new_page().insert_textbox(pymupdf.Rect(72, 72, 520, 700), text)
    pdf.save(SAMPLES / "solar.pdf")

    d = docx.Document()
    d.add_paragraph("Employees get 20 annual leave days.")
    d.save(SAMPLES / "policy.docx")

    rng = np.random.default_rng(1)
    df = pd.DataFrame({"city": rng.choice(["Karak", "Peshawar"], 50), "marks": rng.normal(60, 10, 50).round(1)})
    df.loc[0:4, "marks"] = np.nan
    df = pd.concat([df, df.iloc[:3]], ignore_index=True)
    df.to_csv(SAMPLES / "marks.csv", index=False)
    df.to_excel(SAMPLES / "marks.xlsx", index=False)
    Image.new("RGB", (3000, 2000), (10, 200, 30)).save(SAMPLES / "photo.png")
    (SAMPLES / "fake.pdf").write_text("this is not a pdf")
    (SAMPLES / "scan.pdf").write_bytes(_blank_pdf())
    return SAMPLES


def _blank_pdf() -> bytes:
    import pymupdf

    doc = pymupdf.open()
    doc.new_page()
    return doc.tobytes()
