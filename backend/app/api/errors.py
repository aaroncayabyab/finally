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
from app.errors import NotOnWatchlist, TradeRejected
from app.market import InvalidTickerError

log = logging.getLogger(__name__)

_LOCATIONS = ("body", "query", "path")


def _flatten(exc: RequestValidationError) -> str:
    """Join every validation error as "field: message" with "; ", in field order."""
    parts = []
    for err in exc.errors():
        field = ".".join(
            str(p) for p in err["loc"] if p not in _LOCATIONS and not isinstance(p, int)
        )
        if err["type"] == "json_invalid":
            message = "Request body is not valid JSON"
        elif err["type"] == "missing" and not field:
            message = "Request body is required"
        else:
            message = str(err["msg"]).removeprefix("Value error, ")
        parts.append(f"{field}: {message}" if field else message)
    return "; ".join(parts)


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

    # Starlette sends this 500 from its outermost middleware, outside
    # SecurityHeadersMiddleware, so the response carries the security headers itself.
    @app.exception_handler(Exception)
    async def _unexpected(_: Request, exc: Exception) -> JSONResponse:
        log.exception("Unhandled error")
        return _detail(500, "Internal server error", dict(SECURITY_HEADERS))
