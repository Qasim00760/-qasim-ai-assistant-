"""Safe handling of uploaded files.

- Only known file types are accepted, checked by extension AND by file content.
- Files are saved under a random name inside data/uploads/<kind>/, never under the user's file name,
  so a crafted name like "../../windows/x" cannot write outside the uploads folder.
- Files are only ever read back through database ids, never through a path from the client.
"""

from __future__ import annotations

import io
import re
import uuid
from pathlib import Path

from fastapi import UploadFile

from app.core.config import get_settings
from app.core.errors import AppError

DOCUMENT_TYPES = {"pdf", "docx", "txt", "csv", "xlsx"}
DATASET_TYPES = {"csv", "xlsx", "xls"}
IMAGE_TYPES = {"png", "jpg", "jpeg", "webp", "bmp", "gif"}

ZIP_MAGIC = b"PK\x03\x04"
OLE_MAGIC = b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"


def clean_filename(name: str | None) -> str:
    name = (name or "file").replace("\\", "/").split("/")[-1]
    name = re.sub(r"[\x00-\x1f\x7f]", "", name).strip() or "file"
    return name[:200]


def extension(name: str) -> str:
    return name.rsplit(".", 1)[-1].lower() if "." in name else ""


async def read_limited(upload: UploadFile, max_mb: int) -> bytes:
    limit = max_mb * 1024 * 1024
    buf = bytearray()
    while True:
        chunk = await upload.read(1024 * 1024)
        if not chunk:
            break
        buf.extend(chunk)
        if len(buf) > limit:
            raise AppError(f"File is larger than the {max_mb} MB limit.", code="file_too_large", status_code=413)
    if not buf:
        raise AppError("The file is empty.", code="empty_file")
    return bytes(buf)


def _looks_like_text(data: bytes) -> bool:
    sample = data[:8192]
    if b"\x00" in sample:
        return False
    for enc in ("utf-8", "cp1252"):
        try:
            sample.decode(enc)
            return True
        except UnicodeDecodeError:
            continue
    return False


def check_content(ext: str, data: bytes) -> None:
    ok = True
    if ext == "pdf":
        ok = data[:1024].lstrip().startswith(b"%PDF")
    elif ext in ("docx", "xlsx"):
        ok = data.startswith(ZIP_MAGIC)
    elif ext == "xls":
        ok = data.startswith(OLE_MAGIC)
    elif ext in ("txt", "csv"):
        ok = _looks_like_text(data)
    if not ok:
        raise AppError(f"The file content does not match a .{ext} file.", code="invalid_file")


def check_type(filename: str, allowed: set[str]) -> str:
    ext = extension(filename)
    if ext not in allowed:
        raise AppError(
            f"Unsupported file type '.{ext or '?'}'. Allowed: {', '.join(sorted(allowed))}.",
            code="unsupported_file",
            status_code=415,
        )
    return ext


def store(kind: str, ext: str, data: bytes) -> str:
    """Save uploaded bytes under a random name and return that name."""
    settings = get_settings()
    stored = f"{uuid.uuid4().hex}.{ext}"
    if settings.files_in_db:
        from app.database.session import SessionLocal
        from app.models import StoredFile

        with SessionLocal() as db:
            db.add(StoredFile(name=stored, kind=kind, data=data))
            db.commit()
        return stored
    folder = settings.uploads_dir / kind
    folder.mkdir(parents=True, exist_ok=True)
    (folder / stored).write_bytes(data)
    return stored


def _check_name(stored_name: str) -> None:
    # stored_name always comes from our database, but double-check it is a plain file name.
    if not re.fullmatch(r"[0-9a-f]{32}\.[a-z0-9]{2,5}", stored_name or ""):
        raise AppError("Invalid stored file reference.", code="invalid_file", status_code=400)


def path_for(kind: str, stored_name: str) -> Path:
    _check_name(stored_name)
    base = (get_settings().uploads_dir / kind).resolve()
    path = (base / stored_name).resolve()
    if base not in path.parents:
        raise AppError("Invalid stored file reference.", code="invalid_file", status_code=400)
    return path


def read(kind: str, stored_name: str) -> bytes:
    """Return the bytes of an uploaded file (from the database on the live site, from disk on a laptop)."""
    _check_name(stored_name)
    if get_settings().files_in_db:
        from app.database.session import SessionLocal
        from app.models import StoredFile

        with SessionLocal() as db:
            row = db.get(StoredFile, stored_name)
            if row is None:
                raise AppError("The uploaded file is missing. Please upload it again.", code="file_missing", status_code=404)
            return bytes(row.data)
    path = path_for(kind, stored_name)
    if not path.exists():
        raise AppError("The uploaded file is missing. Please upload it again.", code="file_missing", status_code=404)
    return path.read_bytes()


def delete_stored(kind: str, stored_name: str) -> None:
    try:
        _check_name(stored_name)
        if get_settings().files_in_db:
            from app.database.session import SessionLocal
            from app.models import StoredFile

            with SessionLocal() as db:
                row = db.get(StoredFile, stored_name)
                if row is not None:
                    db.delete(row)
                    db.commit()
            return
        path_for(kind, stored_name).unlink(missing_ok=True)
    except (AppError, OSError):
        pass


def limit_mb(configured: int) -> int:
    cap = get_settings().upload_cap_mb
    return min(configured, cap) if cap else configured


MAX_IMAGE_SIDE = 1280  # smaller images = much faster vision models on CPU


def process_image(data: bytes) -> tuple[bytes, str, int, int]:
    """Validate an image with Pillow, shrink it if very large, and return (bytes, ext, width, height)."""
    from PIL import Image, ImageOps, UnidentifiedImageError

    Image.MAX_IMAGE_PIXELS = 60_000_000
    try:
        with Image.open(io.BytesIO(data)) as probe:
            probe.verify()
        img = Image.open(io.BytesIO(data))
        img = ImageOps.exif_transpose(img)
        img.load()
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError) as exc:
        raise AppError("This file is not a valid image.", code="invalid_file") from exc

    if getattr(img, "is_animated", False):
        img.seek(0)
    if img.mode not in ("RGB", "L"):
        background = Image.new("RGB", img.size, (255, 255, 255))
        if img.mode in ("RGBA", "LA", "P"):
            rgba = img.convert("RGBA")
            background.paste(rgba, mask=rgba.split()[-1])
            img = background
        else:
            img = img.convert("RGB")
    img.thumbnail((MAX_IMAGE_SIDE, MAX_IMAGE_SIDE))
    out = io.BytesIO()
    img.save(out, format="JPEG", quality=88)
    return out.getvalue(), "jpg", img.width, img.height
