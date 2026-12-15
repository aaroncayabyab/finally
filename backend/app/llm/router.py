"""Chat endpoints (PLAN.md §8): GET /api/chat history, POST /api/chat one turn."""

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field, field_validator

from app.llm.client import LLMError
from app.llm.service import chat_history, handle_chat

router = APIRouter(prefix="/api/chat", tags=["chat"])

MAX_MESSAGE_LENGTH = 4000


class ChatRequest(BaseModel):
    message: str = Field(min_length=1, max_length=MAX_MESSAGE_LENGTH)

    @field_validator("message")
    @classmethod
    def not_blank(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Message must not be empty")
        return value


@router.get("")
async def get_chat() -> dict:
    return {"messages": chat_history()}


@router.post("")
async def post_chat(body: ChatRequest, request: Request) -> dict:
    cache = request.app.state.price_cache
    source = request.app.state.market_source
    try:
        return await handle_chat(body.message, cache, source)
    except LLMError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc
