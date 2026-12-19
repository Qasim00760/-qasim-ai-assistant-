"""Document text extraction, chunking, local indexing and retrieval (RAG).

Search works in two ways and combines them:
- Meaning search: chunks are turned into vectors by a local Ollama embedding model
  (default nomic-embed-text) and compared with cosine similarity using numpy.
- Keyword search: a BM25 ranking that needs no model at all.
If no embedding model is installed, documents still work with keyword search.
Vectors are stored inside the same SQLite database, so there is no extra database to install.
"""

from __future__ import annotations

import logging
import math
import re
from collections import Counter

import numpy as np
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.database.session import SessionLocal
from app.models import Document, DocumentChunk
from app.services import files, models_service, ollama
from app.services.settings_service import load_settings

log = logging.getLogger("documents")

CHUNK_CHARS = 1000
CHUNK_OVERLAP = 150
EMBED_BATCH = 16
MAX_TABLE_ROWS = 5000


# ------------------------------------------------------------------ extraction

def _decode_text(data: bytes) -> str:
    for enc in ("utf-8-sig", "utf-8", "cp1252", "latin-1"):
        try:
            return data.decode(enc)
        except UnicodeDecodeError:
            continue
    return data.decode("utf-8", "replace")


def extract(path, ext: str) -> tuple[list[tuple[int | None, str]], int]:
    """Return ([(page_number_or_None, text), ...], page_count)."""
    if ext == "pdf":
        try:
            import pymupdf as fitz  # PyMuPDF
        except ImportError:  # older PyMuPDF
            import fitz

        segments = []
        with fitz.open(path) as pdf:
            if pdf.needs_pass:
                raise AppError("This PDF is password protected. Remove the password and upload it again.", code="invalid_file")
            for i, page in enumerate(pdf, start=1):
                text = page.get_text("text") or ""
                if text.strip():
                    segments.append((i, text))
            pages = pdf.page_count
        if not segments:
            raise AppError(
                "No text could be read from this PDF. It is probably a scanned image; text recognition (OCR) is not included.",
                code="no_text",
            )
        return segments, pages

    if ext == "docx":
        import docx

        d = docx.Document(str(path))
        parts = [p.text for p in d.paragraphs if p.text.strip()]
        for table in d.tables:
            for row in table.rows:
                cells = [c.text.strip() for c in row.cells]
                if any(cells):
                    parts.append(" | ".join(cells))
        text = "\n".join(parts)
        if not text.strip():
            raise AppError("This Word file has no text.", code="no_text")
        return [(None, text)], 0

    if ext == "txt":
        text = _decode_text(path.read_bytes())
        if not text.strip():
            raise AppError("This text file is empty.", code="no_text")
        return [(None, text)], 0

    if ext in ("csv", "xlsx"):
        from app.services.data_analysis import read_table

        df, _ = read_table(path, ext)
        df = df.head(MAX_TABLE_ROWS)
        segments = []
        cols = [str(c) for c in df.columns]
        for start in range(0, len(df), 40):
            block = df.iloc[start : start + 40]
            lines = [f"Rows {start + 1} to {start + len(block)}"]
            for _, row in block.iterrows():
                lines.append("; ".join(f"{c}: {v}" for c, v in zip(cols, row.tolist()) if str(v) not in ("nan", "None", "")))
            segments.append((None, "\n".join(lines)))
        if not segments:
            raise AppError("This table has no rows.", code="no_text")
        return segments, 0

    raise AppError(f"Unsupported document type .{ext}", code="unsupported_file", status_code=415)


def chunk_text(segments: list[tuple[int | None, str]]) -> list[tuple[int | None, str]]:
    chunks: list[tuple[int | None, str]] = []
    for page, text in segments:
        text = re.sub(r"[ \t]+", " ", text)
        text = re.sub(r"\n{3,}", "\n\n", text).strip()
        if not text:
            continue
        paragraphs = [p.strip() for p in re.split(r"\n\s*\n|\n", text) if p.strip()]
        current = ""
        for para in paragraphs:
            while len(para) > CHUNK_CHARS:  # very long paragraph: hard split
                head, para = para[:CHUNK_CHARS], para[CHUNK_CHARS - CHUNK_OVERLAP :]
                if current:
                    chunks.append((page, current))
                    current = ""
                chunks.append((page, head))
            if len(current) + len(para) + 1 > CHUNK_CHARS and current:
                chunks.append((page, current))
                current = current[-CHUNK_OVERLAP:] + "\n" + para
            else:
                current = f"{current}\n{para}" if current else para
        if current.strip():
            chunks.append((page, current))
    return chunks


# ------------------------------------------------------------------ indexing

async def _embed_chunks(db: Session, doc: Document, chunks: list[DocumentChunk]) -> bool:
    settings = load_settings(db)
    try:
        models = await models_service.inventory(settings)
    except AppError:
        return False
    model = models_service.pick_embedding_model(models, settings)
    if not model:
        return False
    for i in range(0, len(chunks), EMBED_BATCH):
        batch = chunks[i : i + EMBED_BATCH]
        vectors = await ollama.embed(settings.ollama_url, model["name"], [c.text for c in batch])
        if len(vectors) != len(batch):
            raise AppError("Embedding model returned an unexpected result.", code="embedding_failed")
        for chunk, vec in zip(batch, vectors):
            arr = np.asarray(vec, dtype=np.float32)
            chunk.embedding = arr.tobytes()
            chunk.norm = float(np.linalg.norm(arr)) or 1.0
    doc.index_type = "vector"
    doc.embedding_model = model["name"]
    return True


async def process_document(doc_id: str) -> None:
    """Background job: extract text, split into chunks, and build the search index."""
    db = SessionLocal()
    try:
        doc = db.get(Document, doc_id)
        if not doc:
            return
        try:
            path = files.path_for("documents", doc.stored_name)
            segments, pages = extract(path, doc.file_type)
            pieces = chunk_text(segments)
            doc.pages = pages
            doc.characters = sum(len(t) for _, t in segments)
            doc.chunks.clear()
            db.flush()
            chunk_rows = [DocumentChunk(document_id=doc.id, chunk_index=i, page=p, text=t) for i, (p, t) in enumerate(pieces)]
            db.add_all(chunk_rows)
            doc.chunk_count = len(chunk_rows)
            doc.index_type = "keyword"
            doc.embedding_model = None
            db.commit()
            try:
                await _embed_chunks(db, doc, chunk_rows)
            except AppError as exc:
                log.warning("Embedding failed for %s, using keyword search: %s", doc.filename, exc.message)
                for c in chunk_rows:
                    c.embedding = None
                    c.norm = None
                doc.index_type = "keyword"
            doc.status = "ready"
            doc.error = None
            db.commit()
            log.info("Indexed %s: %d chunks (%s)", doc.filename, doc.chunk_count, doc.index_type)
        except AppError as exc:
            db.rollback()
            doc = db.get(Document, doc_id)
            if doc:
                doc.status, doc.error = "failed", exc.message
                db.commit()
        except Exception as exc:  # unreadable or corrupt file
            log.exception("Failed to process document %s", doc_id)
            db.rollback()
            doc = db.get(Document, doc_id)
            if doc:
                doc.status = "failed"
                doc.error = f"Could not read this file. It may be damaged or in an unsupported format. ({type(exc).__name__})"
                db.commit()
    finally:
        db.close()


# ------------------------------------------------------------------ retrieval

TOKEN_RE = re.compile(r"[\w']+", re.UNICODE)
STOPWORDS = set(
    "the a an and or of to in on for is are was were be been it this that with as by at from what which who how why when "
    "does do did can could should would about into than then there their they them your you i me my we our ka ki ke hai "
    "hain ko se me mein kya ye yeh wo woh aur".split()
)


def _tokens(text: str) -> list[str]:
    return [t for t in TOKEN_RE.findall(text.lower()) if t not in STOPWORDS and len(t) > 1]


def _bm25_rank(query: str, chunks: list[DocumentChunk]) -> list[tuple[DocumentChunk, float]]:
    q = _tokens(query)
    if not q or not chunks:
        return []
    docs = [_tokens(c.text) for c in chunks]
    n = len(docs)
    avgdl = sum(len(d) for d in docs) / n or 1
    df = Counter()
    for d in docs:
        df.update(set(d))
    k1, b = 1.5, 0.75
    scored = []
    for chunk, toks in zip(chunks, docs):
        tf = Counter(toks)
        score = 0.0
        for term in q:
            if term not in tf:
                continue
            idf = math.log(1 + (n - df[term] + 0.5) / (df[term] + 0.5))
            score += idf * tf[term] * (k1 + 1) / (tf[term] + k1 * (1 - b + b * len(toks) / avgdl))
        if score > 0:
            scored.append((chunk, score))
    scored.sort(key=lambda x: x[1], reverse=True)
    return scored


async def _vector_rank(db: Session, query: str, chunks: list[DocumentChunk]) -> list[tuple[DocumentChunk, float]]:
    with_vec = [c for c in chunks if c.embedding]
    if not with_vec:
        return []
    model_names = {c.document.embedding_model for c in with_vec if c.document.embedding_model}
    if len(model_names) != 1:
        return []
    settings = load_settings(db)
    model_name = model_names.pop()
    try:
        [qvec] = await ollama.embed(settings.ollama_url, model_name, [query])
    except (AppError, ValueError):
        return []
    q = np.asarray(qvec, dtype=np.float32)
    qn = float(np.linalg.norm(q)) or 1.0
    matrix = np.stack([np.frombuffer(c.embedding, dtype=np.float32) for c in with_vec])
    if matrix.shape[1] != q.shape[0]:
        return []
    norms = np.array([c.norm or 1.0 for c in with_vec], dtype=np.float32)
    sims = (matrix @ q) / (norms * qn)
    order = np.argsort(-sims)
    return [(with_vec[i], float(sims[i])) for i in order]


async def retrieve(db: Session, query: str, document_ids: list[str], top_k: int = 5) -> list[dict]:
    """Find the most relevant chunks using meaning search + keyword search (reciprocal rank fusion)."""
    docs = db.scalars(select(Document).where(Document.id.in_(document_ids), Document.status == "ready")).all()
    if not docs:
        return []
    chunks = db.scalars(select(DocumentChunk).where(DocumentChunk.document_id.in_([d.id for d in docs]))).all()
    keyword = _bm25_rank(query, chunks)
    vector = await _vector_rank(db, query, chunks)

    fused: dict[int, float] = {}
    for ranking in (vector[:30], keyword[:30]):
        for rank, (chunk, _) in enumerate(ranking):
            fused[chunk.id] = fused.get(chunk.id, 0.0) + 1.0 / (60 + rank)
    by_id = {c.id: c for c in chunks}
    best = sorted(fused.items(), key=lambda x: x[1], reverse=True)[:top_k]
    method = "hybrid" if vector else "keyword"
    results = []
    for cid, score in best:
        c = by_id[cid]
        results.append(
            {
                "document_id": c.document_id,
                "filename": c.document.filename,
                "page": c.page,
                "chunk_index": c.chunk_index,
                "score": round(score, 5),
                "method": method,
                "text": c.text,
            }
        )
    return results


def spread_chunks(db: Session, document_ids: list[str], char_budget: int) -> list[dict]:
    """For summaries: pick chunks spread evenly across each document, within a size budget."""
    docs = db.scalars(select(Document).where(Document.id.in_(document_ids), Document.status == "ready")).all()
    if not docs:
        return []
    per_doc = max(char_budget // len(docs), 1500)
    out = []
    for doc in docs:
        chunks = doc.chunks
        if not chunks:
            continue
        count = max(1, min(len(chunks), per_doc // CHUNK_CHARS))
        step = len(chunks) / count
        picked = [chunks[int(i * step)] for i in range(count)]
        for c in picked:
            out.append({"document_id": doc.id, "filename": doc.filename, "page": c.page, "chunk_index": c.chunk_index, "score": None, "method": "overview", "text": c.text})
    return out


def format_context(sources: list[dict]) -> str:
    blocks = []
    for i, s in enumerate(sources, start=1):
        where = f"{s['filename']}" + (f", page {s['page']}" if s.get("page") else "")
        blocks.append(f"[{i}] ({where})\n{s['text']}")
    return "\n\n".join(blocks)


def public_sources(sources: list[dict]) -> list[dict]:
    out = []
    for i, s in enumerate(sources, start=1):
        excerpt = re.sub(r"\s+", " ", s["text"]).strip()
        out.append({**{k: v for k, v in s.items() if k != "text"}, "ref": i, "excerpt": excerpt[:400]})
    return out
