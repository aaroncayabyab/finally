# backend/app/api/__init__.py
"""HTTP routes for portfolio, trades, the watchlist and system checks (PLAN.md §8).

Include `api_router` with the real routes, then `api_not_found` last of all the API routers.
"""

from fastapi import APIRouter

from app.api.portfolio import router as portfolio_router
from app.api.system import api_not_found
from app.api.system import router as system_router
from app.api.watchlist import router as watchlist_router

api_router = APIRouter()
api_router.include_router(system_router)
api_router.include_router(portfolio_router)
api_router.include_router(watchlist_router)

__all__ = ["api_not_found", "api_router"]
