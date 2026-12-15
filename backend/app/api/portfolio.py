# backend/app/api/portfolio.py
"""Portfolio routes: POST /api/portfolio/trade (PLAN.md §8)."""

from fastapi import APIRouter, Request

from app.api.schemas import TradeRequest
from app.services.portfolio import Portfolio

router = APIRouter(prefix="/api/portfolio")


@router.post("/trade")
async def execute_trade(body: TradeRequest, request: Request) -> dict[str, object]:
    """Execute a market order at the current cached price; instant fill, no fees."""
    portfolio: Portfolio = request.app.state.portfolio
    result = await portfolio.trade(body.ticker, body.side, body.quantity_decimal)
    return result.to_dict()
