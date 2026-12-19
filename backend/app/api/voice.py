from fastapi import APIRouter, Depends, File, UploadFile
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.database.session import get_db
from app.services import files, voice
from app.services.settings_service import load_settings

router = APIRouter(tags=["voice"])

MAX_AUDIO_MB = 25


@router.get("/voice/status", summary="Is offline voice input available, and is the Whisper model downloaded?")
def voice_status(db: Session = Depends(get_db)):
    return voice.status(load_settings(db).voice_model)


class VoiceDownload(BaseModel):
    model: str = "base"
    confirm: bool = False


@router.post("/voice/download", summary="Download a Whisper speech model once (needs confirm=true)")
def voice_download(body: VoiceDownload):
    if not body.confirm:
        raise AppError("Model downloads need your confirmation (confirm=true).", code="confirmation_required", status_code=428)
    return voice.start_download(body.model)


@router.post("/voice/transcribe", summary="Turn a WAV recording into text, offline")
async def voice_transcribe(file: UploadFile = File(...), db: Session = Depends(get_db)):
    settings = load_settings(db)
    data = await files.read_limited(file, MAX_AUDIO_MB)
    audio, _seconds = voice.read_wav(data)
    return await run_in_threadpool(voice.transcribe, audio, settings.voice_model, settings.voice_language)
