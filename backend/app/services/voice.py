"""Offline speech-to-text with faster-whisper (runs on the CPU, no internet after the model download).

- The Whisper model is downloaded once, only after the user confirms, into data/models/.
- The browser records the microphone and sends a 16 kHz mono WAV file; nothing leaves this computer.
- Reading answers aloud is done in the browser with the Windows voices, so it needs nothing here.
"""

from __future__ import annotations

import io
import logging
import os
import threading
import wave
from pathlib import Path

import numpy as np

from app.core.config import get_settings
from app.core.errors import AppError

log = logging.getLogger("voice")

# Turn off Hugging Face telemetry for the one-time model download
os.environ.setdefault("HF_HUB_DISABLE_TELEMETRY", "1")

MODELS = {
    "base": {"repo": "Systran/faster-whisper-base", "size_mb": 145, "description": "Fast on a laptop CPU. Good for English, fair for Urdu."},
    "small": {"repo": "Systran/faster-whisper-small", "size_mb": 485, "description": "Slower but clearly better, especially for Urdu."},
}
LANGUAGES = {"auto": None, "en": "en", "ur": "ur"}
MAX_SECONDS = 300  # 5 minutes per recording

_import_error: str | None = None
_import_checked = False
_model = None
_model_key: str | None = None
_lock = threading.Lock()
_download = {"state": "idle", "model": None, "error": None}


BLOCKED_MSG = (
    "Windows blocked a file of the speech package ({name}) (Smart App Control). "
    "Voice input cannot run while this block is active. Reading answers aloud still works."
)


def _is_blocked(exc: Exception) -> bool:
    msg = str(exc)
    return "Application Control" in msg or "DLL load failed" in msg


def _stub_av() -> None:
    """faster-whisper imports PyAV only to decode audio files. We always pass it a numpy
    array (our own WAV reader), so a harmless placeholder module is enough when Windows
    blocks PyAV's DLLs."""
    import sys
    import types

    stub = types.ModuleType("av")
    stub.__qasim_stub__ = True
    sys.modules["av"] = stub


def _check_import() -> str | None:
    """Return None if faster-whisper can be loaded, otherwise a readable reason."""
    global _import_checked, _import_error
    if _import_checked:
        return _import_error
    _import_checked = True
    _import_error = None
    # Check the native parts one by one so we can say which one Windows blocked.
    for name, required in (("ctranslate2", True), ("tokenizers", True), ("av", False)):
        try:
            __import__(name)
        except ModuleNotFoundError:
            if required:
                _import_error = "The speech package is not installed. Run setup.ps1 again."
                return _import_error
            _stub_av()
        except Exception as exc:
            log.warning("%s could not load: %s", name, exc)
            if not required:
                _stub_av()  # not needed for our use, so work around it
                continue
            if _is_blocked(exc):
                _import_error = BLOCKED_MSG.format(name=name)
            else:
                _import_error = f"The speech package could not load ({name}): {type(exc).__name__}: {str(exc)[:200]}"
            return _import_error
    try:
        import faster_whisper  # noqa: F401
    except ModuleNotFoundError:
        _import_error = "The speech package is not installed. Run setup.ps1 again."
    except Exception as exc:
        log.warning("faster-whisper unavailable: %s", exc)
        if _is_blocked(exc):
            _import_error = BLOCKED_MSG.format(name="faster-whisper")
        else:
            _import_error = f"The speech package could not load: {type(exc).__name__}: {str(exc)[:200]}"
    return _import_error


def model_dir(size: str) -> Path:
    return get_settings().data_dir / "models" / f"whisper-{size}"


def is_downloaded(size: str) -> bool:
    d = model_dir(size)
    return (d / "model.bin").exists() and (d / "config.json").exists()


def status(size: str) -> dict:
    error = _check_import()
    return {
        "available": error is None,
        "error": error,
        "model": size,
        "model_downloaded": is_downloaded(size),
        "models": {k: {**v, "downloaded": is_downloaded(k)} for k, v in MODELS.items()},
        "download": dict(_download),
    }


def _download_worker(size: str) -> None:
    try:
        from huggingface_hub import snapshot_download

        target = model_dir(size)
        target.mkdir(parents=True, exist_ok=True)
        snapshot_download(
            MODELS[size]["repo"],
            local_dir=str(target),
            allow_patterns=["config.json", "model.bin", "tokenizer.json", "vocabulary.*", "preprocessor_config.json"],
        )
        if not is_downloaded(size):
            raise RuntimeError("download finished but model files are missing")
        _download.update({"state": "done", "error": None})
        log.info("Whisper %s downloaded to %s", size, target)
    except Exception as exc:
        log.exception("Whisper download failed")
        _download.update({"state": "error", "error": f"Download failed: {type(exc).__name__}: {str(exc)[:200]}. Check the internet connection and try again."})


def start_download(size: str) -> dict:
    if size not in MODELS:
        raise AppError("Unknown voice model.", code="bad_request", status_code=422)
    error = _check_import()
    if error:
        raise AppError(error, code="voice_unavailable", status_code=409)
    if is_downloaded(size):
        raise AppError("This voice model is already downloaded.", code="already_installed", status_code=409)
    if _download["state"] == "downloading":
        raise AppError("A download is already running.", code="busy", status_code=409)
    _download.update({"state": "downloading", "model": size, "error": None})
    threading.Thread(target=_download_worker, args=(size,), daemon=True).start()
    return dict(_download)


def read_wav(data: bytes) -> tuple[np.ndarray, float]:
    """Decode a PCM WAV file into float32 mono samples at 16 kHz."""
    try:
        with wave.open(io.BytesIO(data)) as w:
            channels, width, rate, frames = w.getnchannels(), w.getsampwidth(), w.getframerate(), w.getnframes()
            raw = w.readframes(frames)
    except (wave.Error, EOFError) as exc:
        raise AppError("The recording is not a valid WAV file.", code="invalid_file") from exc
    if width != 2:
        raise AppError("Only 16-bit WAV recordings are supported.", code="invalid_file")
    audio = np.frombuffer(raw, dtype="<i2").astype(np.float32) / 32768.0
    if channels > 1:
        audio = audio.reshape(-1, channels).mean(axis=1)
    if rate != 16000 and len(audio):
        # Simple linear resampling to the 16 kHz Whisper expects
        duration = len(audio) / rate
        target = np.linspace(0, len(audio) - 1, int(duration * 16000))
        audio = np.interp(target, np.arange(len(audio)), audio).astype(np.float32)
    seconds = len(audio) / 16000
    if seconds < 0.3:
        raise AppError("The recording is too short. Hold the button a little longer.", code="too_short", status_code=422)
    if seconds > MAX_SECONDS:
        raise AppError("Recordings can be up to 5 minutes.", code="too_long", status_code=413)
    return audio, seconds


def _get_model(size: str):
    global _model, _model_key
    if _model is not None and _model_key == size:
        return _model
    from faster_whisper import WhisperModel

    threads = max(1, min(4, (os.cpu_count() or 4) // 2 or 1))
    log.info("Loading Whisper %s (int8, %d threads)", size, threads)
    _model = WhisperModel(str(model_dir(size)), device="cpu", compute_type="int8", cpu_threads=threads, local_files_only=True)
    _model_key = size
    return _model


def transcribe(audio: np.ndarray, size: str, language: str) -> dict:
    """Blocking call; run it in a worker thread."""
    error = _check_import()
    if error:
        raise AppError(error, code="voice_unavailable", status_code=409)
    if not is_downloaded(size):
        raise AppError(
            f"The voice model '{size}' is not downloaded yet. Open Settings > Voice and press Download.",
            code="voice_model_missing",
            status_code=409,
        )
    with _lock:
        model = _get_model(size)
        segments, info = model.transcribe(
            audio,
            language=LANGUAGES.get(language),
            task="transcribe",
            beam_size=1,  # greedy decoding: much faster on CPU
            vad_filter=False,
            condition_on_previous_text=False,
        )
        text = " ".join(s.text.strip() for s in segments).strip()
    return {"text": text, "language": getattr(info, "language", None), "duration": round(getattr(info, "duration", 0.0), 1)}


def unload() -> None:
    global _model, _model_key
    with _lock:
        _model = None
        _model_key = None
