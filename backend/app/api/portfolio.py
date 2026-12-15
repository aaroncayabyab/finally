"""Portfolio routes: valuation, trades, history and reset (PLAN.md §8)."""

from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from app.api.deps import get_market_source, get_price_cache
from app.database import get_history
from app.market import MarketDataSource, PriceCache
from app.services.portfolio import portfolio_view, reset_portfolio
from app.services.trading import TradeRejected, TradeValidationError, execute_trade

router = APIRouter(prefix="/api/portfolio", tags=["portfolio"])

Cache = Annotated[PriceCache, Depends(get_price_cache)]
Source = Annotated[MarketDataSource, Depends(get_market_source)]

HISTORY_MAX_POINTS = 500


class TradeRequest(BaseModel):
    # Loosely typed on purpose: execute_trade validates, so manual and AI trades get
    # the same rules and messages.
    ticker: Any
    quantity: Any
    side: Any


@router.get("")
async def get_portfolio(cache: Cache) -> dict:
    return portfolio_view(cache)


@router.post("/trade")
async def trade(body: TradeRequest, cache: Cache, source: Source) -> dict:
    try:
        return await execute_trade(body.ticker, body.side, body.quantity, cache, source)
    except TradeValidationError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except TradeRejected as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.get("/history")
async def history() -> dict:
    return {"snapshots": get_history(max_points=HISTORY_MAX_POINTS)}


@router.post("/reset")
async def reset(cache: Cache, source: Source) -> dict:
    return await reset_portfolio(cache, source)
