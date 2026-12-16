# backend/app/api/chat.py
"""Chat routes: GET /api/chat and POST /api/chat (PLAN.md §8-9).

POST carries the same-origin guard (decision D-01): a chat message can trade. GET is
read-only. This router is included by app.main, not app.api: app.services.chat imports
app.api.schemas, so the package init must not import this module (import-cycle rule).
"""

from typing import Annotated

from fastapi import APIRouter, Depends, Request

from app.api.deps import require_same_origin
from app.api.schemas import ChatRequest
from app.services.chat import ChatService

router = APIRouter(prefix="/api/chat", tags=["chat"])


def get_chat_service(request: Request) -> ChatService:
    return request.app.state.chat_service


@router.get("")
async def list_chat(
    chat: Annotated[ChatService, Depends(get_chat_service)],
) -> dict[str, object]:
    """The conversation, oldest first; restores the chat panel after a page refresh."""
    return {"messages": await chat.history()}


@router.post("", dependencies=[Depends(require_same_origin)])
async def send_chat(
    body: ChatRequest, chat: Annotated[ChatService, Depends(get_chat_service)]
) -> dict[str, object]:
    """Send a message; returns the assistant reply with the result of every action."""
    return await chat.send(body.message)
