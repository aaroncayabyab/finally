# backend/app/api/watchlist.py
"""Watchlist routes: GET/POST /api/watchlist and DELETE /api/watchlist/{ticker} (PLAN.md §8).

Every change goes through Portfolio, which re-syncs the priced set after its commit. The
state-changing routes carry the same-origin guard (decision D-01).
"""

from typing import Annotated

from fastapi import APIRouter, Depends, Response

from app.api.deps import get_portfolio, require_same_origin
from app.api.schemas import WatchlistAddRequest
from app.market import normalize_ticker
from app.services.portfolio import Portfolio

router = APIRouter(prefix="/api/watchlist")


@router.get("")
async def list_watchlist(
    portfolio: Annotated[Portfolio, Depends(get_portfolio)],
) -> dict[str, object]:
    """Watched tickers in watchlist order, with price, previous and reference price."""
    return {"tickers": await portfolio.get_watchlist()}


@router.post("", dependencies=[Depends(require_same_origin)])
async def add_to_watchlist(
    body: WatchlistAddRequest, portfolio: Annotated[Portfolio, Depends(get_portfolio)]
) -> dict[str, object]:
    """Watch a ticker and return its entry. Adding one already present is a no-op."""
    return await portfolio.add_to_watchlist(body.ticker)


@router.delete(
    "/{ticker}",
    status_code=204,
    response_class=Response,
    dependencies=[Depends(require_same_origin)],
)
async def remove_from_watchlist(
    ticker: str, portfolio: Annotated[Portfolio, Depends(get_portfolio)]
) -> Response:
    """Stop watching a ticker: 204, or 404 when it is not on the watchlist."""
    # InvalidTickerError maps to 422 (app/api/errors.py).
    await portfolio.remove_from_watchlist(normalize_ticker(ticker))
    return Response(status_code=204)
