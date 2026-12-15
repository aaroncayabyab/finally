# backend/app/api/portfolio.py
"""Portfolio routes: GET /api/portfolio and POST /api/portfolio/trade (PLAN.md §8)."""

from typing import Annotated

from fastapi import APIRouter, Depends

from app.api.deps import get_portfolio, require_same_origin
from app.api.schemas import TradeRequest
from app.services.portfolio import Portfolio

router = APIRouter(prefix="/api/portfolio")


@router.get("")
async def read_portfolio(
    portfolio: Annotated[Portfolio, Depends(get_portfolio)],
) -> dict[str, object]:
    """Cash, positions and unrealized P&L at the latest cached prices; null when unpriced."""
    return (await portfolio.get_portfolio()).to_dict()


@router.post("/trade", dependencies=[Depends(require_same_origin)])
async def execute_trade(
    body: TradeRequest, portfolio: Annotated[Portfolio, Depends(get_portfolio)]
) -> dict[str, object]:
    """Execute a market order at the current cached price; instant fill, no fees."""
    result = await portfolio.trade(body.ticker, body.side, body.quantity_decimal)
    return result.to_dict()
