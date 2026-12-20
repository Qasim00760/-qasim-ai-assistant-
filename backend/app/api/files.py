from typing import Literal

from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, Query, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.errors import AppError, NotFoundError
from app.database.session import get_db
from app.models import Dataset, Document, ImageFile
from app.services import data_analysis, documents, files, llm, models_service
from app.services.settings_service import load_settings

router = APIRouter(tags=["files"])


def _doc_out(d: Document) -> dict:
    return {
        "id": d.id,
        "filename": d.filename,
        "file_type": d.file_type,
        "size_bytes": d.size_bytes,
        "pages": d.pages,
        "characters": d.characters,
        "chunk_count": d.chunk_count,
        "status": d.status,
        "index_type": d.index_type,
        "embedding_model": d.embedding_model,
        "error": d.error,
        "created_at": d.created_at,
    }


def _ds_out(d: Dataset) -> dict:
    return {
        "id": d.id,
        "filename": d.filename,
        "file_type": d.file_type,
        "size_bytes": d.size_bytes,
        "rows": d.rows,
        "columns": d.columns,
        "sheet_name": d.sheet_name,
        "created_at": d.created_at,
    }


def _img_out(i: ImageFile) -> dict:
    return {"id": i.id, "filename": i.filename, "width": i.width, "height": i.height, "size_bytes": i.size_bytes, "url": f"/api/images/{i.id}/file", "created_at": i.created_at}


@router.post("/upload", summary="Upload a document, dataset or image")
async def upload(
    background: BackgroundTasks,
    file: UploadFile = File(...),
    purpose: Literal["document", "dataset", "image"] = Form(...),
    db: Session = Depends(get_db),
):
    cfg = get_settings()
    name = files.clean_filename(file.filename)

    if purpose == "document":
        ext = files.check_type(name, files.DOCUMENT_TYPES)
        data = await files.read_limited(file, files.limit_mb(cfg.max_document_mb))
        files.check_content(ext, data)
        stored = files.store("documents", ext, data)
        doc = Document(filename=name, stored_name=stored, file_type=ext, size_bytes=len(data), status="processing")
        db.add(doc)
        db.commit()
        if cfg.files_in_db:
            # Live site: there is no "after the response" on serverless, so index right away.
            await documents.process_document(doc.id)
            db.refresh(doc)
        else:
            background.add_task(documents.process_document, doc.id)
        return {"purpose": "document", "item": _doc_out(doc)}

    if purpose == "dataset":
        ext = files.check_type(name, files.DATASET_TYPES)
        data = await files.read_limited(file, files.limit_mb(cfg.max_dataset_mb))
        files.check_content(ext, data)
        df, sheet = data_analysis.read_table(data, ext)
        if df.empty and len(df.columns) == 0:
            raise AppError("The table is empty.", code="empty_file")
        stored = files.store("datasets", ext, data)
        ds = Dataset(filename=name, stored_name=stored, file_type=ext, size_bytes=len(data), rows=len(df), columns=df.shape[1], sheet_name=sheet)
        db.add(ds)
        db.commit()
        return {"purpose": "dataset", "item": _ds_out(ds)}

    ext = files.check_type(name, files.IMAGE_TYPES)
    data = await files.read_limited(file, files.limit_mb(cfg.max_image_mb))
    processed, out_ext, w, h = files.process_image(data)
    stored = files.store("images", out_ext, processed)
    img = ImageFile(filename=name, stored_name=stored, mime_type="image/jpeg", width=w, height=h, size_bytes=len(processed))
    db.add(img)
    db.commit()
    return {"purpose": "image", "item": _img_out(img)}


# ---------------------------------------------------------------- documents

@router.get("/documents", summary="Document library")
def list_documents(db: Session = Depends(get_db)):
    return [_doc_out(d) for d in db.scalars(select(Document).order_by(Document.created_at.desc())).all()]


@router.get("/documents/{doc_id}")
def get_document(doc_id: str, db: Session = Depends(get_db)):
    doc = db.get(Document, doc_id)
    if not doc:
        raise NotFoundError("Document not found")
    out = _doc_out(doc)
    out["preview"] = " ".join(doc.chunks[0].text.split())[:600] if doc.chunks else ""
    return out


@router.delete("/documents/{doc_id}", status_code=204)
def delete_document(doc_id: str, db: Session = Depends(get_db)):
    doc = db.get(Document, doc_id)
    if not doc:
        raise NotFoundError("Document not found")
    files.delete_stored("documents", doc.stored_name)
    db.delete(doc)
    db.commit()


@router.post("/documents/{doc_id}/reindex", summary="Rebuild the search index (for example after installing an embedding model)")
async def reindex_document(doc_id: str, background: BackgroundTasks, db: Session = Depends(get_db)):
    doc = db.get(Document, doc_id)
    if not doc:
        raise NotFoundError("Document not found")
    doc.status = "processing"
    doc.error = None
    db.commit()
    if get_settings().files_in_db:
        await documents.process_document(doc.id)
        db.refresh(doc)
    else:
        background.add_task(documents.process_document, doc.id)
    return _doc_out(doc)


class DocumentQuery(BaseModel):
    question: str = Field(..., min_length=1, max_length=4000)
    document_ids: list[str] | None = None
    top_k: int = Field(5, ge=1, le=12)


@router.post("/documents/query", summary="Find the passages that best match a question (no AI answer, just retrieval)")
async def query_documents(body: DocumentQuery, db: Session = Depends(get_db)):
    ids = body.document_ids or [d.id for d in db.scalars(select(Document).where(Document.status == "ready")).all()]
    if not ids:
        raise AppError("No processed documents to search.", code="no_documents")
    results = await documents.retrieve(db, body.question, ids, top_k=body.top_k)
    return {"results": documents.public_sources(results)}


# ---------------------------------------------------------------- datasets

def _load(db: Session, ds_id: str, sheet: str | None = None):
    ds = db.get(Dataset, ds_id)
    if not ds:
        raise NotFoundError("Dataset not found")
    def raw() -> bytes:
        return files.read("datasets", ds.stored_name)

    return ds, raw, data_analysis.get_frame(ds.id, raw, ds.file_type, sheet or ds.sheet_name)


@router.get("/datasets")
def list_datasets(db: Session = Depends(get_db)):
    return [_ds_out(d) for d in db.scalars(select(Dataset).order_by(Dataset.created_at.desc())).all()]


@router.delete("/datasets/{ds_id}", status_code=204)
def delete_dataset(ds_id: str, db: Session = Depends(get_db)):
    ds = db.get(Dataset, ds_id)
    if not ds:
        raise NotFoundError("Dataset not found")
    files.delete_stored("datasets", ds.stored_name)
    data_analysis.forget(ds.id)
    db.delete(ds)
    db.commit()


class AnalyzeRequest(BaseModel):
    dataset_id: str
    sheet: str | None = None


@router.post("/data/analyze", summary="Profile a dataset with pandas: types, missing values, statistics, cleaning tips")
def analyze(body: AnalyzeRequest, db: Session = Depends(get_db)):
    ds, path, df = _load(db, body.dataset_id, body.sheet)
    if body.sheet and body.sheet != ds.sheet_name:
        ds.sheet_name = body.sheet
        ds.rows, ds.columns = len(df), df.shape[1]
        db.commit()
    prof = data_analysis.profile(df)
    return {
        "dataset": _ds_out(ds),
        "sheets": data_analysis.sheet_names(path(), ds.file_type) if ds.file_type in ("xlsx", "xls") else [],
        "profile": prof,
        "suggestions": data_analysis.cleaning_suggestions(df, prof),
        "preview": {"columns": [str(c) for c in df.columns], "rows": data_analysis.rows_to_json(df.head(50))},
    }


@router.get("/data/{ds_id}/rows", summary="Page through dataset rows")
def rows(ds_id: str, offset: int = Query(0, ge=0), limit: int = Query(50, ge=1, le=data_analysis.MAX_PREVIEW_ROWS), db: Session = Depends(get_db)):
    _, _, df = _load(db, ds_id)
    return {"total": len(df), "offset": offset, "columns": [str(c) for c in df.columns], "rows": data_analysis.rows_to_json(df.iloc[offset : offset + limit])}


class ChartRequest(BaseModel):
    dataset_id: str
    kind: Literal["histogram", "bar", "line", "scatter"]
    x: str
    y: str | None = None
    agg: Literal["mean", "sum", "count", "median", "min", "max"] = "mean"
    bins: int = Field(20, ge=5, le=50)


@router.post("/data/chart", summary="Compute chart data with pandas")
def chart(body: ChartRequest, db: Session = Depends(get_db)):
    _, _, df = _load(db, body.dataset_id)
    return data_analysis.chart(df, body.kind, body.x, body.y, body.agg, body.bins)


# ---------------------------------------------------------------- images

@router.get("/images")
def list_images(db: Session = Depends(get_db)):
    return [_img_out(i) for i in db.scalars(select(ImageFile).order_by(ImageFile.created_at.desc()).limit(100)).all()]


@router.get("/images/{image_id}/file", summary="Image file (by id only)")
def image_file(image_id: str, db: Session = Depends(get_db)):
    img = db.get(ImageFile, image_id)
    if not img:
        raise NotFoundError("Image not found")
    return Response(content=files.read("images", img.stored_name), media_type=img.mime_type, headers={"Cache-Control": "private, max-age=86400"})


class ImageAnalyzeRequest(BaseModel):
    image_id: str
    question: str = Field("Describe this image in detail.", max_length=4000)
    model: str | None = None


@router.post("/image/analyze", summary="Ask one question about an image (needs a vision model)")
async def analyze_image(body: ImageAnalyzeRequest, db: Session = Depends(get_db)):
    import base64

    settings = load_settings(db)
    img = db.get(ImageFile, body.image_id)
    if not img:
        raise NotFoundError("Image not found")
    model = await models_service.resolve_model(settings, "image", body.model, needs_vision=True)
    from app.services.prompts import system_prompt

    encoded = base64.b64encode(files.read("images", img.stored_name)).decode()
    answer = await llm.chat(
        settings.ollama_url,
        model,
        [{"role": "system", "content": system_prompt("image")}, {"role": "user", "content": body.question, "images": [encoded]}],
        temperature=settings.temperature,
        max_tokens=settings.max_tokens,
        context_length=settings.context_length,
        keep_alive=settings.keep_alive,
    )
    return {"model": model, "answer": answer}
