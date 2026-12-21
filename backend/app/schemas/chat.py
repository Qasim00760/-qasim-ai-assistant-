from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

Mode = Literal["general", "coding", "data", "documents", "image", "english"]


class ChatRequest(BaseModel):
    message: str = Field("", max_length=20000)
    conversation_id: str | None = None
    mode: Mode = "general"
    model: str | None = Field(None, max_length=120)
    image_ids: list[str] = Field(default_factory=list, max_length=4)
    document_ids: list[str] | None = Field(None, max_length=20)
    dataset_id: str | None = None
    action: Literal["ask", "summarize"] = "ask"
    regenerate: bool = False
    web_search: bool = False
    temperature: float | None = Field(None, ge=0.0, le=2.0)


class ToolRequest(BaseModel):
    tool: str = Field(..., max_length=40)
    input: str = Field(..., min_length=1, max_length=20000)
    options: dict[str, str] = Field(default_factory=dict)
    model: str | None = Field(None, max_length=120)


class MessageOut(BaseModel):
    id: str
    role: str
    content: str
    model: str | None
    status: str
    image_ids: list
    sources: list
    created_at: datetime

    model_config = {"from_attributes": True}


class ConversationOut(BaseModel):
    id: str
    title: str
    mode: str
    model: str | None
    context: dict
    created_at: datetime
    updated_at: datetime
    snippet: str | None = None

    model_config = {"from_attributes": True}


class ConversationDetail(ConversationOut):
    messages: list[MessageOut]


class ConversationCreate(BaseModel):
    title: str | None = Field(None, max_length=200)
    mode: Mode = "general"
    model: str | None = None


class ConversationUpdate(BaseModel):
    title: str | None = Field(None, min_length=1, max_length=200)
    model: str | None = None
    context: dict | None = None
