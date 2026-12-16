# backend/app/services/chat.py
"""The chat flow: ask the model, validate its actions, execute and store the turn (PLAN.md §9).

The LLM call holds no lock. Only Portfolio.apply_chat_turn takes the portfolio lock, after
a parsed reply exists, so a failed, malformed or timed-out call executes and stores nothing.
"""

import logging
import math

from pydantic import ValidationError

from app.api.schemas import TradeRequest, flatten_validation_errors
from app.errors import ChatBusy
from app.llm import LLMClient, LLMReply, LLMTrade, LLMWatchlistChange, build_messages
from app.market import InvalidTickerError, normalize_ticker
from app.services.portfolio import Portfolio, TradeCommand, WatchCommand

__all__ = [
    "MAX_TRADES_PER_REPLY",
    "MAX_WATCHLIST_CHANGES_PER_REPLY",
    "TRADE_CAP_ERROR",
    "WATCHLIST_CAP_ERROR",
    "ChatService",
    "plan_actions",
]

log = logging.getLogger(__name__)

# CHAT-08: per-reply limits, counted by position before validation. The system prompt
# states them; the schema does not (no maxItems), so a longer list is never silently cut.
MAX_TRADES_PER_REPLY = 10
MAX_WATCHLIST_CHANGES_PER_REPLY = 10
TRADE_CAP_ERROR = "Not executed: at most 10 trades per reply"
WATCHLIST_CAP_ERROR = "Not executed: at most 10 watchlist changes per reply"

_ECHO_LENGTH = 12  # how much of an invalid ticker a failed result repeats back


def _echo_ticker(raw: str) -> str:
    """The raw ticker as the model wrote it, stripped, uppercased and cut short."""
    return raw.strip().upper()[:_ECHO_LENGTH]


def _echo_quantity(quantity: float) -> float | None:
    """Stored with allow_nan=False, so a non-finite echo becomes null."""
    return quantity if math.isfinite(quantity) else None


def _failed_watch(change: LLMWatchlistChange, error: str) -> dict[str, object]:
    return {
        "ticker": _echo_ticker(change.ticker),
        "action": change.action,
        "status": "failed",
        "error": error,
    }


def _failed_trade(trade: LLMTrade, error: str) -> dict[str, object]:
    return {
        "ticker": _echo_ticker(trade.ticker),
        "side": trade.side,
        "quantity": _echo_quantity(trade.quantity),
        "price": None,
        "status": "failed",
        "error": error,
    }


def plan_actions(
    reply: LLMReply,
) -> tuple[list[WatchCommand | dict[str, object]], list[TradeCommand | dict[str, object]]]:
    """Validate every action in the reply, in order, into a command or a failed result.

    Each list is capped first, by position (CHAT-08): items past the cap fail with the cap
    error without being validated, and invalid items inside the cap still use a slot. Each
    LLM trade then goes through TradeRequest.model_validate, the rules a manual trade
    meets (STATE.md D-3), and each watchlist ticker through normalize_ticker. A value that
    fails becomes a failed result with a readable error; the other actions still run.
    """
    changes = reply.watchlist_changes
    watch: list[WatchCommand | dict[str, object]] = []
    for change in changes[:MAX_WATCHLIST_CHANGES_PER_REPLY]:
        try:
            watch.append(WatchCommand(normalize_ticker(change.ticker), change.action))
        except InvalidTickerError as exc:
            watch.append(_failed_watch(change, str(exc)))
    watch += [
        _failed_watch(c, WATCHLIST_CAP_ERROR) for c in changes[MAX_WATCHLIST_CHANGES_PER_REPLY:]
    ]

    trades: list[TradeCommand | dict[str, object]] = []
    for trade in reply.trades[:MAX_TRADES_PER_REPLY]:
        try:
            req = TradeRequest.model_validate(
                {"ticker": trade.ticker, "side": trade.side, "quantity": trade.quantity}
            )
        except ValidationError as exc:
            trades.append(_failed_trade(trade, flatten_validation_errors(exc.errors())))
            continue
        trades.append(TradeCommand(req.ticker, req.side, req.quantity_decimal))
    trades += [_failed_trade(t, TRADE_CAP_ERROR) for t in reply.trades[MAX_TRADES_PER_REPLY:]]
    return watch, trades


class ChatService:
    """One chat turn at a time: a second message while one is in flight is rejected (CHAT-09)."""

    def __init__(self, portfolio: Portfolio, client: LLMClient) -> None:
        self._portfolio = portfolio
        self._client = client
        # One event loop: the check and the set below have no await between them.
        self._busy = False

    async def send(self, text: str) -> dict[str, object]:
        """Answer one user message and return the stored assistant message (PLAN.md §8).

        Raises ChatBusy (409) while another message is in flight, LLMUnavailable (503)
        without a usable client, and LLMFailed (502) or LLMTimeout (504) from the call. In
        every error case nothing is executed or stored.
        """
        if self._busy:
            raise ChatBusy()
        self._busy = True
        try:
            self._client.ensure_available()
            # PLAN.md §9 steps 1-3: portfolio context and the last 20 messages. The prompt
            # holds the user's text and portfolio, so it is never logged.
            view = await self._portfolio.get_portfolio()
            watch = await self._portfolio.get_watchlist()
            history = await self._portfolio.recent_chat(limit=20)
            messages = build_messages(
                {"portfolio": view.to_dict(), "watchlist": watch}, history, text
            )
            reply = await self._client.complete(messages)
            watch, trades = plan_actions(reply)
            return await self._portfolio.apply_chat_turn(text, reply.message, watch, trades)
        finally:
            self._busy = False

    async def history(self) -> list[dict[str, object]]:
        """Every stored message, oldest first (GET /api/chat)."""
        return await self._portfolio.chat_history()
