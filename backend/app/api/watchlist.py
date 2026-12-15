"""Watchlist routes (PLAN.md §8)."""

from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel

from app.api.deps import get_market_source, get_price_cache
from app.market import InvalidTickerError, MarketDataSource, PriceCache
from app.services.watchlist import (
    NotOnWatchlist,
    add_to_watchlist,
    remove_from_watchlist,
    watchlist_view,
)

router = APIRouter(prefix="/api/watchlist", tags=["watchlist"])

Cache = Annotated[PriceCache, Depends(get_price_cache)]
Source = Annotated[MarketDataSource, Depends(get_market_source)]


class WatchlistAdd(BaseModel):
    ticker: Any  # validated by normalize_ticker, so every bad ticker gets the same message


@router.get("")
async def get_watchlist(cache: Cache) -> dict:
    return watchlist_view(cache)


@router.post("")
async def add(body: WatchlistAdd, cache: Cache, source: Source) -> dict:
    try:
        return await add_to_watchlist(body.ticker, cache, source)
    except InvalidTickerError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.delete("/{ticker}", status_code=204)
async def remove(ticker: str, source: Source) -> Response:
    try:
        await remove_from_watchlist(ticker, source)
    except InvalidTickerError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except NotOnWatchlist as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return Response(status_code=204)
