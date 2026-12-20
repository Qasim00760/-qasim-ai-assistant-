from fastapi import APIRouter, Depends, File, UploadFile
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.errors import AppError
from app.database.session import get_db
from app.services import files, llm, voice
from app.services.settings_service import load_settings

router = APIRouter(tags=["voice"])

MAX_AUDIO_MB = 25
CLOUD_MAX_SECONDS = 120  # a 2 minute 16 kHz WAV is about 3.8 MB, under Vercel's 4.5 MB request limit


def _cloud_status() -> dict:
    model = get_settings().groq_voice_model
    return {
        "available": bool(get_settings().groq_api_key),
        "error": None if get_settings().groq_api_key else "The Groq API key is not set, so voice input is off.",
        "cloud": True,
        "engine": model,
        "max_seconds": CLOUD_MAX_SECONDS,
        "model": "base",
        "model_downloaded": True,
        "models": {},
        "download": {"state": "idle", "model": None, "error": None},
    }


@router.get("/voice/status", summary="Is voice input available (and, on a laptop, is the Whisper model downloaded)?")
def voice_status(db: Session = Depends(get_db)):
    if llm.is_cloud():
        return _cloud_status()
    return {**voice.status(load_settings(db).voice_model), "cloud": False, "max_seconds": voice.MAX_SECONDS}


class VoiceDownload(BaseModel):
    model: str = "base"
    confirm: bool = False


@router.post("/voice/download", summary="Download a Whisper speech model once (laptop only, needs confirm=true)")
def voice_download(body: VoiceDownload):
    if not body.confirm:
        raise AppError("Model downloads need your confirmation (confirm=true).", code="confirmation_required", status_code=428)
    if llm.is_cloud():
        raise AppError("Nothing to download on the live site; Groq runs Whisper.", code="not_supported", status_code=409)
    return voice.start_download(body.model)


@router.post("/voice/transcribe", summary="Turn a WAV recording into text")
async def voice_transcribe(file: UploadFile = File(...), db: Session = Depends(get_db)):
    settings = load_settings(db)
    data = await files.read_limited(file, files.limit_mb(MAX_AUDIO_MB))
    audio, seconds = voice.read_wav(data)  # validates the recording on both laptop and live site
    if llm.is_cloud():
        if seconds > CLOUD_MAX_SECONDS:
            raise AppError("On the live site recordings can be up to 2 minutes.", code="too_long", status_code=413)
        from app.services import groq

        return await groq.transcribe(data, "recording.wav", get_settings().groq_voice_model, voice.LANGUAGES.get(settings.voice_language))
    return await run_in_threadpool(voice.transcribe, audio, settings.voice_model, settings.voice_language)
