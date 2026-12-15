# backend/app/api/__init__.py
"""HTTP routes for portfolio, trades and the watchlist (PLAN.md §8)."""

from fastapi import APIRouter

from app.api.portfolio import router as portfolio_router

api_router = APIRouter()
api_router.include_router(portfolio_router)

__all__ = ["api_router"]
