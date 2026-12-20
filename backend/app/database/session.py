import threading
from collections.abc import Iterator

from sqlalchemy import create_engine, event
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker
from sqlalchemy.pool import NullPool

from app.core.config import get_settings


class Base(DeclarativeBase):
    pass


_settings = get_settings()
_settings.ensure_dirs()


def _postgres_url(url: str) -> str:
    url = url.strip()
    for old in ("postgres://", "postgresql://"):
        if url.startswith(old):
            return "postgresql+psycopg://" + url[len(old):]
    return url


if _settings.uses_postgres:
    # Serverless: one short connection per request (works with the Supabase/Neon poolers).
    # prepare_threshold=None turns off prepared statements, which transaction poolers do not support.
    engine = create_engine(
        _postgres_url(_settings.database_url),
        poolclass=NullPool,
        pool_pre_ping=True,
        connect_args={"prepare_threshold": None, "connect_timeout": 10},
    )
else:
    engine = create_engine(
        f"sqlite:///{_settings.database_path.as_posix()}",
        connect_args={"check_same_thread": False, "timeout": 30},
    )

    @event.listens_for(engine, "connect")
    def _sqlite_pragmas(dbapi_conn, _record):  # pragma: no cover - simple setup
        cur = dbapi_conn.cursor()
        cur.execute("PRAGMA journal_mode=WAL")
        cur.execute("PRAGMA foreign_keys=ON")
        cur.close()


SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)

_ready = False
_ready_lock = threading.Lock()


def init_db() -> None:
    global _ready
    # Import models so they register with Base before create_all
    from app import models  # noqa: F401

    with _ready_lock:
        if not _ready:
            Base.metadata.create_all(bind=engine)
            _ready = True


def get_db() -> Iterator[Session]:
    if not _ready:  # serverless platforms may skip the startup event
        try:
            init_db()
        except OperationalError as exc:
            from app.core.errors import AppError

            reason = str(getattr(exc, "orig", exc)).strip().splitlines()[0][:200]
            raise AppError(
                f"Could not connect to the database. Check DATABASE_URL (password, and the Transaction pooler link). Details: {reason}",
                code="database_unavailable",
                status_code=503,
            ) from exc
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
