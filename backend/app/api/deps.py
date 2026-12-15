# backend/app/api/deps.py
"""Request dependencies: app state accessors and the same-origin guard.

The Origin guard is an approved deviation from PLAN.md §8 (decision D-01, RESEARCH
Assumption A3). The app has no login, so without it any web page open in the user's
browser could trade or reset the account. Every state-changing route declares it,
including the Phase 3 chat POST.
"""

import os
from urllib.parse import urlsplit

from fastapi import HTTPException, Request

from app.market import MarketDataSource, PriceCache
from app.services.portfolio import Portfolio

# Comma-separated extra origins allowed to send state-changing requests, e.g. a Next.js
# dev server on another port. Empty by default; entries must match exactly.
ALLOWED_ORIGINS_ENV = "FINALLY_ALLOWED_ORIGINS"


def get_price_cache(request: Request) -> PriceCache:
    return request.app.state.price_cache


def get_market_source(request: Request) -> MarketDataSource:
    return request.app.state.market_source


def get_portfolio(request: Request) -> Portfolio:
    return request.app.state.portfolio


def _normalize_origin(origin: str) -> str:
    return origin.strip().rstrip("/").lower()


def _allowed_origins() -> set[str]:
    """Read per request, so a test or restart picks up a changed environment."""
    raw = os.environ.get(ALLOWED_ORIGINS_ENV, "")
    return {_normalize_origin(o) for o in raw.split(",") if o.strip()}


def require_same_origin(request: Request) -> None:
    """Reject a request whose Origin names another site, or is "null", with 403.

    Requests without an Origin header (curl, Playwright's request API, same-origin GETs)
    pass. A browser always sends Origin on a cross-site POST, so the guard holds there.
    """
    origin = request.headers.get("origin")
    if origin is None:
        return
    normalized = _normalize_origin(origin)
    if normalized in _allowed_origins():
        return
    parts = urlsplit(normalized)
    host = request.headers.get("host", "").lower()
    same_host = bool(host) and parts.netloc == host
    if normalized != "null" and parts.scheme in ("http", "https") and same_host:
        return
    raise HTTPException(status_code=403, detail="Cross-origin request rejected")
