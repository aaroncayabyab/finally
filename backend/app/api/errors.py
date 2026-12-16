# backend/app/api/errors.py
"""One error format for every response: {"detail": "<human-readable string>"} (PLAN.md §8).

FastAPI's default validation errors put a list in `detail`; this flattens them into one
string. Domain errors map to their PLAN.md status codes, and anything unexpected becomes a
generic 500 that never carries exception text or a traceback.
"""

import logging
from collections.abc import Mapping

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.api.headers import SECURITY_HEADERS
from app.api.schemas import flatten_validation_errors
from app.errors import (
    ChatBusy,
    LLMFailed,
    LLMTimeout,
    LLMUnavailable,
    NotOnWatchlist,
    TradeRejected,
)
from app.market import InvalidTickerError

log = logging.getLogger(__name__)


def _flatten(exc: RequestValidationError) -> str:
    """Join every validation error as "field: message" with "; ", in field order."""
    return flatten_validation_errors(exc.errors())


def _detail(status: int, message: str, headers: Mapping[str, str] | None = None) -> JSONResponse:
    return JSONResponse(status_code=status, content={"detail": message}, headers=headers)


def install_error_handlers(app: FastAPI) -> None:
    """Register the handlers that give every error the {"detail": str} shape."""

    @app.exception_handler(RequestValidationError)
    async def _validation(_: Request, exc: RequestValidationError) -> JSONResponse:
        return _detail(422, _flatten(exc))

    # FastAPI's HTTPException subclasses Starlette's, so this also covers router 404/405.
    @app.exception_handler(StarletteHTTPException)
    async def _http(_: Request, exc: StarletteHTTPException) -> JSONResponse:
        return _detail(exc.status_code, str(exc.detail), exc.headers)  # keeps Allow on 405

    @app.exception_handler(InvalidTickerError)  # raised outside Pydantic; defensive
    async def _ticker(_: Request, exc: InvalidTickerError) -> JSONResponse:
        return _detail(422, str(exc))

    @app.exception_handler(TradeRejected)
    async def _rejected(_: Request, exc: TradeRejected) -> JSONResponse:
        return _detail(400, str(exc))

    @app.exception_handler(NotOnWatchlist)
    async def _not_on_watchlist(_: Request, exc: NotOnWatchlist) -> JSONResponse:
        return _detail(404, str(exc))

    # Chat errors carry fixed details (app/errors.py); library text never reaches a client.
    @app.exception_handler(LLMUnavailable)
    async def _llm_unavailable(_: Request, exc: LLMUnavailable) -> JSONResponse:
        return _detail(503, str(exc))

    @app.exception_handler(LLMFailed)
    async def _llm_failed(_: Request, exc: LLMFailed) -> JSONResponse:
        return _detail(502, str(exc))

    @app.exception_handler(LLMTimeout)
    async def _llm_timeout(_: Request, exc: LLMTimeout) -> JSONResponse:
        return _detail(504, str(exc))

    @app.exception_handler(ChatBusy)
    async def _chat_busy(_: Request, exc: ChatBusy) -> JSONResponse:
        return _detail(409, str(exc))

    # Starlette sends this 500 from its outermost middleware, outside
    # SecurityHeadersMiddleware, so the response carries the security headers itself.
    @app.exception_handler(Exception)
    async def _unexpected(_: Request, exc: Exception) -> JSONResponse:
        log.exception("Unhandled error")
        return _detail(500, "Internal server error", dict(SECURITY_HEADERS))
