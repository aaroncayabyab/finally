# backend/app/llm/prompt.py
"""The messages sent to the model for one chat turn (PLAN.md §9 "How It Works", CHAT-03).

In order: the FinAlly system prompt, a second system message with the current portfolio as
compact JSON, the stored history oldest first (assistant rows carry their action results,
so the model sees past failures), then the user's new message last. Takes plain mappings, so
this module imports nothing from app.services or app.api. Nothing here is ever logged.
"""

import json
from collections.abc import Mapping, Sequence
from decimal import Decimal
from typing import Any

__all__ = ["SYSTEM_PROMPT", "build_messages"]

CONTEXT_PREFIX = "Current portfolio (JSON):"

# PLAN.md §9 "System Prompt Guidance", plus the trade rules the executor enforces, so the
# model is told the limits rather than silently cut off.
SYSTEM_PROMPT = """\
You are FinAlly, an AI trading assistant inside a simulated trading workstation. The money \
is virtual, but treat every decision with care.

What you do:
- Analyze the user's portfolio: composition, risk concentration, and unrealized P&L.
- Suggest trades with brief reasoning grounded in the numbers you are given.
- Place trades only when the user asks for them or agrees to one you suggested. Never trade \
on your own initiative.
- Manage the watchlist proactively: you may add or remove tickers when it helps the user.
- When you trade a ticker that is neither on the watchlist nor held, add it to the watchlist \
in the same reply.

How trades work:
- Orders are market orders that fill at the current price, with no fees.
- Your actions run after your message is written, so describe trades as submitted. Never \
describe a trade as completed or filled.
- At most 10 trades and at most 10 watchlist changes per reply; anything beyond that is not \
executed.
- Quantity must be greater than 0 with at most 4 decimal places.
- Tickers are 1 to 5 letters, optionally followed by a class suffix such as BRK.B.
- A ticker with no price yet (null in the portfolio data) cannot be traded.
- Earlier assistant messages end with "Action results:", showing what actually happened, \
including failures and their reasons. Rely on those results, and if an action failed, say \
so plainly with its reason rather than rewording it.

Style:
- Be concise and data-driven. Quote figures from the portfolio data.
- Write plain text without markdown.
- Never use urgency, fear of missing out, or guaranteed-return language to push a trade.

Respond with the structured JSON you are asked for: message, trades and watchlist_changes, \
using empty lists when there are no actions."""

_POSITION_KEYS = (
    "ticker",
    "quantity",
    "avg_cost",
    "current_price",
    "unrealized_pnl",
    "unrealized_pnl_percent",
)


def _change_percent(price: object, reference: object) -> float | None:
    """Daily change % (PLAN.md §6), rounded to 2 dp; None when it cannot be computed."""
    if not isinstance(price, int | float) or not isinstance(reference, int | float):
        return None
    if reference == 0:
        return None
    return round((price - reference) / reference * 100, 2)


def _context(context: Mapping[str, Any]) -> dict[str, object]:
    """The portfolio and watchlist reduced to what the model needs."""
    portfolio = context["portfolio"]
    watchlist = context["watchlist"]
    return {
        "cash_balance": portfolio["cash_balance"],
        "total_value": portfolio["total_value"],
        "unrealized_pnl": portfolio["unrealized_pnl"],
        "positions": [{key: p[key] for key in _POSITION_KEYS} for p in portfolio["positions"]],
        "watchlist": [
            {
                "ticker": w["ticker"],
                "price": w["price"],
                "change_percent": _change_percent(w["price"], w["reference_price"]),
            }
            for w in watchlist
        ],
    }


def _qty(value: object) -> str:
    """A quantity without trailing zeros or exponent notation; "?" when unknown."""
    if not isinstance(value, int | float):
        return "?"
    return format(Decimal(str(value)).normalize(), "f")


def _result(head: str, item: Mapping[str, Any]) -> str:
    """One action's outcome: "<head> executed at $1.23" or "<head> failed: <reason>"."""
    if item.get("status") != "executed":
        return f"{head} failed: {item.get('error')}"
    price = item.get("price")
    if isinstance(price, int | float):
        return f"{head} executed at ${price:,.2f}"
    return f"{head} executed"


def _action_line(actions: Mapping[str, Any] | None) -> str:
    """One phrase per action, watchlist changes first, joined by "; "; empty when none."""
    if not actions:
        return ""
    phrases = [
        _result(f"{c['action']} {c['ticker']}", c) for c in actions.get("watchlist_changes", [])
    ]
    phrases += [
        _result(f"{t['side']} {_qty(t['quantity'])} {t['ticker']}", t)
        for t in actions.get("trades", [])
    ]
    return "; ".join(phrases)


def _history_message(row: Mapping[str, Any]) -> dict[str, str]:
    """A stored row as a prompt message; an assistant row gains its action results."""
    content = str(row["content"])
    if row["role"] == "assistant":
        line = _action_line(row.get("actions"))
        if line:
            content = f"{content}\n\nAction results: {line}"
    return {"role": str(row["role"]), "content": content}


def build_messages(
    context: Mapping[str, Any],
    history: Sequence[Mapping[str, Any]],
    text: str,
) -> list[dict[str, str]]:
    """The full prompt for one turn.

    `context` is {"portfolio": PortfolioView.to_dict(), "watchlist": get_watchlist()};
    `history` is recent_chat() output, oldest first; `text` is the new user message, sent
    verbatim as the last message.
    """
    encoded = json.dumps(_context(context), separators=(",", ":"), allow_nan=False)
    return [
        {"role": "system", "content": SYSTEM_PROMPT},
        {"role": "system", "content": f"{CONTEXT_PREFIX}\n{encoded}"},
        *(_history_message(row) for row in history),
        {"role": "user", "content": text},
    ]
