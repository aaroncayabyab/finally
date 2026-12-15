"""Chat orchestration: prompt -> LLM (or mock) -> execute actions -> store (PLAN.md §9).

If the LLM call fails, nothing is executed or stored. Otherwise watchlist changes run
first, then trades, in order and independently; each gets its own result.
"""

import logging

from app.database import (
    TradeRejected,
    add_chat_message,
    get_chat_messages,
    get_watchlist_tickers,
)
from app.llm.client import call_llm, mock_enabled
from app.llm.mock import mock_response
from app.llm.prompt import HISTORY_LIMIT, build_context, build_messages
from app.llm.schema import ChatResponse, TradeRequest, WatchlistChange
from app.market import MarketDataSource, PriceCache
from app.services.portfolio import portfolio_view
from app.services.trading import TradeValidationError, execute_trade
from app.services.watchlist import NotOnWatchlist, add_to_watchlist, remove_from_watchlist

logger = logging.getLogger(__name__)

# Errors whose message is meant for the user; anything else is reported generically.
_EXPECTED_ERRORS = (TradeRejected, TradeValidationError, NotOnWatchlist, ValueError)


def _error_text(exc: Exception) -> str:
    if isinstance(exc, _EXPECTED_ERRORS):
        return str(exc) or type(exc).__name__
    logger.exception("Unexpected error executing a chat action")
    return "Unexpected error"


def _clean(ticker: str) -> str:
    return ticker.strip().upper()


async def _apply_watchlist_change(
    change: WatchlistChange, cache: PriceCache, source: MarketDataSource
) -> dict:
    result = {"ticker": _clean(change.ticker), "action": change.action}
    try:
        if change.action == "add":
            item = await add_to_watchlist(change.ticker, cache, source)
            result["ticker"] = item["ticker"]
        else:
            await remove_from_watchlist(change.ticker, source)
    except Exception as exc:
        return {**result, "status": "failed", "error": _error_text(exc)}
    return {**result, "status": "executed", "error": None}


async def _apply_trade(trade: TradeRequest, cache: PriceCache, source: MarketDataSource) -> dict:
    result = {"ticker": _clean(trade.ticker), "side": trade.side, "quantity": trade.quantity}
    try:
        filled = await execute_trade(trade.ticker, trade.side, trade.quantity, cache, source)
    except Exception as exc:
        return {**result, "price": None, "status": "failed", "error": _error_text(exc)}
    return {
        "ticker": filled["ticker"],
        "side": filled["side"],
        "quantity": filled["quantity"],
        "price": filled["price"],
        "status": "executed",
        "error": None,
    }


async def execute_actions(
    response: ChatResponse, cache: PriceCache, source: MarketDataSource
) -> dict:
    """Watchlist changes first, then trades; one failure never stops the others."""
    watchlist_results = [
        await _apply_watchlist_change(c, cache, source) for c in response.watchlist_changes
    ]
    trade_results = [await _apply_trade(t, cache, source) for t in response.trades]
    return {"watchlist_changes": watchlist_results, "trades": trade_results}


async def get_response(user_message: str, cache: PriceCache) -> ChatResponse:
    """The structured response, from the mock or the real model. Raises LLMError."""
    if mock_enabled():
        return mock_response(user_message)
    context = build_context(portfolio_view(cache), get_watchlist_tickers(), cache)
    history = get_chat_messages(limit=HISTORY_LIMIT)
    return await call_llm(build_messages(context, history, user_message))


async def handle_chat(user_message: str, cache: PriceCache, source: MarketDataSource) -> dict:
    """Run one chat turn and return the stored assistant message."""
    response = await get_response(user_message, cache)  # raises before anything changes
    actions = await execute_actions(response, cache, source)
    add_chat_message("user", user_message, None)
    return add_chat_message("assistant", response.message, actions)


def chat_history() -> list[dict]:
    return get_chat_messages()
