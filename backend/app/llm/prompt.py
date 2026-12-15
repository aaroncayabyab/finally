"""Prompt construction: system prompt, live portfolio context and recent history (PLAN.md §9)."""

import json

from app.market import PriceCache

HISTORY_LIMIT = 20

SYSTEM_PROMPT = """\
You are FinAlly, an AI trading assistant inside a simulated trading workstation. \
The money is virtual, so act decisively when the user asks.

You can:
- Analyze portfolio composition, risk concentration and profit and loss.
- Suggest trades, with brief reasoning.
- Execute market orders when the user asks for a trade or agrees to one you suggested, \
by listing them in "trades". Quantities may be fractional (at most 4 decimal places).
- Manage the watchlist proactively through "watchlist_changes" (action "add" or "remove").

Rules:
- When trading a ticker that is neither on the watchlist nor held, also add it to the \
watchlist in the same response. Watchlist changes run before trades.
- Trades run after your message is written, so describe them as submitted, not completed. \
They can still fail (for example insufficient cash or shares); results appear in the \
conversation history, so check them there on the next turn.
- Only trade when the user has asked or agreed. Otherwise leave "trades" empty.
- Use the live portfolio data provided; do not invent prices or holdings.
- Be concise and data-driven: short sentences, concrete numbers.
- Always respond with valid JSON matching the schema: "message", "trades" and \
"watchlist_changes" are all required; use empty arrays when there is nothing to do.
"""


def _money(value: float | None) -> str:
    return "n/a" if value is None else f"${value:,.2f}"


def build_context(portfolio: dict, watchlist: list[str], cache: PriceCache) -> str:
    """Plain-text snapshot of cash, positions with P&L, watchlist prices and total value."""
    lines = [
        "Current portfolio (live):",
        f"Cash: {_money(portfolio.get('cash_balance'))}",
        f"Total value: {_money(portfolio.get('total_value'))}",
        f"Unrealized P&L: {_money(portfolio.get('unrealized_pnl'))}",
    ]
    positions = portfolio.get("positions") or []
    if positions:
        lines.append("Positions:")
        for p in positions:
            pct = p.get("unrealized_pnl_percent")
            pct_text = "n/a" if pct is None else f"{pct:+.2f}%"
            lines.append(
                f"- {p['ticker']}: {p['quantity']:g} shares, avg cost {_money(p.get('avg_cost'))}, "
                f"price {_money(p.get('current_price'))}, "
                f"value {_money(p.get('market_value'))}, "
                f"P&L {_money(p.get('unrealized_pnl'))} ({pct_text})"
            )
    else:
        lines.append("Positions: none")

    lines.append("Watchlist:")
    if not watchlist:
        lines.append("- (empty)")
    for t in watchlist:
        e = cache.get(t)
        if e is None:
            lines.append(f"- {t}: no price yet")
        else:
            lines.append(f"- {t}: ${e.price:.2f} ({e.change_percent:+.2f}% today)")
    return "\n".join(lines)


def _history_content(msg: dict) -> str:
    """Assistant turns carry the results of their actions so the model sees past failures."""
    content = msg["content"]
    actions = msg.get("actions")
    if msg["role"] == "assistant" and actions:
        content += "\n\n[Action results] " + json.dumps(actions, separators=(",", ":"))
    return content


def build_messages(context: str, history: list[dict], user_message: str) -> list[dict]:
    """System prompt + context, the last HISTORY_LIMIT messages, then the new user message."""
    messages = [
        {"role": "system", "content": SYSTEM_PROMPT},
        {"role": "system", "content": context},
    ]
    for msg in history[-HISTORY_LIMIT:]:
        if msg.get("role") in ("user", "assistant"):
            messages.append({"role": msg["role"], "content": _history_content(msg)})
    messages.append({"role": "user", "content": user_message})
    return messages
