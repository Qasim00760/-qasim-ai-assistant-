from fastapi import APIRouter, Depends
from sqlalchemy import delete
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.database.session import get_db
from app.models import Conversation, Message
from app.schemas.settings import AppSettings, SettingsUpdate
from app.services import models_service, ollama
from app.services.settings_service import load_settings, reset_settings, update_settings

router = APIRouter(tags=["settings"])


@router.get("/settings", response_model=AppSettings)
def get_app_settings(db: Session = Depends(get_db)):
    return load_settings(db)


@router.post("/settings", response_model=AppSettings)
def save_settings(update: SettingsUpdate, db: Session = Depends(get_db)):
    new = update_settings(db, update)
    models_service.invalidate_inventory()
    ollama.clear_show_cache()
    return new


@router.post("/settings/reset", response_model=AppSettings)
def reset(db: Session = Depends(get_db)):
    models_service.invalidate_inventory()
    return reset_settings(db)


@router.delete("/history", summary="Delete all conversations and messages")
def clear_history(db: Session = Depends(get_db)):
    db.execute(delete(Message))
    count = db.execute(delete(Conversation)).rowcount
    db.commit()
    return {"deleted_conversations": count}


@router.get("/about")
def about():
    s = get_settings()
    return {
        "name": s.app_name,
        "version": s.app_version,
        "data_folder": str(s.data_dir),
        "database": str(s.database_path),
        "privacy": "All chats, files and AI processing stay on this computer. No analytics or telemetry.",
    }
