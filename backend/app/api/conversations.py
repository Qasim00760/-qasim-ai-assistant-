from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, selectinload

from app.core.errors import NotFoundError
from app.database.session import get_db
from app.models import Conversation, Message
from app.schemas.chat import ConversationCreate, ConversationDetail, ConversationOut, ConversationUpdate

router = APIRouter(tags=["conversations"])


@router.get("/conversations", response_model=list[ConversationOut], summary="List or search conversations")
def list_conversations(
    q: str | None = Query(None, max_length=200, description="Search titles and message text"),
    mode: str | None = None,
    limit: int = Query(100, ge=1, le=500),
    db: Session = Depends(get_db),
):
    stmt = select(Conversation)
    if mode:
        stmt = stmt.where(Conversation.mode == mode)
    snippets: dict[str, str] = {}
    if q and q.strip():
        term = f"%{q.strip()}%"
        matching = select(Message.conversation_id).where(Message.content.ilike(term))
        stmt = stmt.where(or_(Conversation.title.ilike(term), Conversation.id.in_(matching)))
        rows = db.execute(
            select(Message.conversation_id, Message.content).where(Message.content.ilike(term)).order_by(Message.created_at.desc()).limit(500)
        ).all()
        needle = q.strip().lower()
        for cid, content in rows:
            if cid in snippets:
                continue
            idx = content.lower().find(needle)
            start = max(idx - 40, 0)
            snippets[cid] = ("..." if start else "") + " ".join(content[start : idx + len(needle) + 80].split())
    convs = db.scalars(stmt.order_by(Conversation.updated_at.desc()).limit(limit)).all()
    out = []
    for c in convs:
        item = ConversationOut.model_validate(c)
        item.snippet = snippets.get(c.id)
        out.append(item)
    return out


@router.post("/conversations", response_model=ConversationOut, status_code=201)
def create_conversation(body: ConversationCreate, db: Session = Depends(get_db)):
    conv = Conversation(title=body.title or "New chat", mode=body.mode, model=body.model, context={})
    db.add(conv)
    db.commit()
    return conv


@router.get("/conversations/{conversation_id}", response_model=ConversationDetail)
def get_conversation(conversation_id: str, db: Session = Depends(get_db)):
    conv = db.scalars(select(Conversation).options(selectinload(Conversation.messages)).where(Conversation.id == conversation_id)).first()
    if not conv:
        raise NotFoundError("Conversation not found")
    return conv


@router.patch("/conversations/{conversation_id}", response_model=ConversationOut, summary="Rename a conversation or change its model")
def update_conversation(conversation_id: str, body: ConversationUpdate, db: Session = Depends(get_db)):
    conv = db.get(Conversation, conversation_id)
    if not conv:
        raise NotFoundError("Conversation not found")
    if body.title is not None:
        conv.title = body.title.strip()
    if body.model is not None:
        conv.model = body.model or None
    if body.context is not None:
        conv.context = body.context
    db.commit()
    return conv


@router.delete("/conversations/{conversation_id}", status_code=204)
def delete_conversation(conversation_id: str, db: Session = Depends(get_db)):
    conv = db.get(Conversation, conversation_id)
    if not conv:
        raise NotFoundError("Conversation not found")
    db.delete(conv)
    db.commit()


@router.delete("/conversations/{conversation_id}/messages", status_code=204, summary="Clear the messages of one conversation")
def clear_conversation(conversation_id: str, db: Session = Depends(get_db)):
    conv = db.get(Conversation, conversation_id)
    if not conv:
        raise NotFoundError("Conversation not found")
    for m in list(conv.messages):
        db.delete(m)
    db.commit()


@router.get("/stats", summary="Number of saved conversations and messages")
def stats(db: Session = Depends(get_db)):
    return {
        "conversations": db.scalar(select(func.count()).select_from(Conversation)),
        "messages": db.scalar(select(func.count()).select_from(Message)),
    }
