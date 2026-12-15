"""Structured output schema, mock table and prompt construction."""

import json

import pytest

from app.llm.client import LLMFailed, parse_response
from app.llm.mock import mock_response
from app.llm.prompt import HISTORY_LIMIT, SYSTEM_PROMPT, build_context, build_messages
from app.llm.schema import ChatResponse
from app.market import PriceCache

# --- schema ---------------------------------------------------------------


def test_parse_full_response():
    raw = json.dumps(
        {
            "message": "Done",
            "trades": [{"ticker": "AAPL", "side": "buy", "quantity": 2.5}],
            "watchlist_changes": [{"ticker": "PYPL", "action": "add"}],
        }
    )
    resp = parse_response(raw)
    assert resp.message == "Done"
    assert resp.trades[0].quantity == 2.5
    assert resp.watchlist_changes[0].action == "add"


def test_parse_empty_arrays():
    resp = parse_response('{"message": "Hi", "trades": [], "watchlist_changes": []}')
    assert resp.trades == [] and resp.watchlist_changes == []


@pytest.mark.parametrize(
    "raw",
    [
        None,
        "",
        "not json",
        '{"message": "Hi"}',  # arrays are required
        '{"message": "Hi", "trades": [], "watchlist_changes": [], "extra": 1}',
        '{"message": "Hi", "trades": [{"ticker": "AAPL", "side": "hold", "quantity": 1}],'
        ' "watchlist_changes": []}',
        '{"message": "Hi", "trades": [], "watchlist_changes": [{"ticker": "X", "action": "zap"}]}',
        '{"message": "Hi", "trades": [{"ticker": "AAPL", "side": "buy"}], "watchlist_changes": []}',
    ],
)
def test_parse_malformed_raises(raw):
    with pytest.raises(LLMFailed):
        parse_response(raw)


def test_schema_is_strict_for_openai():
    from litellm.utils import type_to_response_format_param

    fmt = type_to_response_format_param(ChatResponse)
    schema = fmt["json_schema"]["schema"]
    assert fmt["json_schema"]["strict"] is True
    assert schema["additionalProperties"] is False
    assert set(schema["required"]) == {"message", "trades", "watchlist_changes"}


# --- mock -----------------------------------------------------------------


@pytest.mark.parametrize(
    "text, message, trades, changes",
    [
        ("Please BUY something", "Buying 1 share of AAPL.", [("AAPL", "buy", 1)], []),
        ("sell it", "Selling 1 share of AAPL.", [("AAPL", "sell", 1)], []),
        ("Add a ticker", "Adding PYPL to your watchlist.", [], [("PYPL", "add")]),
        ("remove one", "Removing PYPL from your watchlist.", [], [("PYPL", "remove")]),
        ("hello", "This is a mock response.", [], []),
        ("buy then sell", "Buying 1 share of AAPL.", [("AAPL", "buy", 1)], []),  # first row wins
        ("add or remove", "Adding PYPL to your watchlist.", [], [("PYPL", "add")]),
    ],
)
def test_mock_table(text, message, trades, changes):
    resp = mock_response(text)
    assert resp.message == message
    assert [(t.ticker, t.side, t.quantity) for t in resp.trades] == trades
    assert [(c.ticker, c.action) for c in resp.watchlist_changes] == changes


def test_mock_returns_independent_copies():
    mock_response("buy").trades.clear()
    assert len(mock_response("buy").trades) == 1


# --- prompt ---------------------------------------------------------------


def _cache() -> PriceCache:
    cache = PriceCache()
    cache.update("AAPL", 192.5, 190.0)
    return cache


PORTFOLIO = {
    "cash_balance": 8100.0,
    "total_value": 10025.0,
    "unrealized_pnl": 25.0,
    "positions": [
        {
            "ticker": "AAPL",
            "quantity": 10,
            "avg_cost": 190.0,
            "current_price": 192.5,
            "market_value": 1925.0,
            "unrealized_pnl": 25.0,
            "unrealized_pnl_percent": 1.32,
        },
        {
            "ticker": "ZZZZ",
            "quantity": 1.5,
            "avg_cost": 10.0,
            "current_price": None,
            "market_value": None,
            "unrealized_pnl": None,
            "unrealized_pnl_percent": None,
        },
    ],
}


def test_context_has_cash_positions_watchlist_and_total():
    text = build_context(PORTFOLIO, ["AAPL", "PYPL"], _cache())
    assert "Cash: $8,100.00" in text
    assert "Total value: $10,025.00" in text
    assert "AAPL: 10 shares, avg cost $190.00, price $192.50" in text
    assert "+1.32%" in text
    assert "ZZZZ: 1.5 shares" in text and "price n/a" in text
    assert "- AAPL: $192.50 (+1.32% today)" in text
    assert "- PYPL: no price yet" in text


def test_context_without_positions():
    portfolio = {**PORTFOLIO, "positions": []}
    assert "Positions: none" in build_context(portfolio, [], PriceCache())


def test_messages_order_history_limit_and_action_results():
    history = [{"role": "user", "content": f"m{i}", "actions": None} for i in range(30)]
    history.append(
        {
            "role": "assistant",
            "content": "Selling 1 share of AAPL.",
            "actions": {
                "watchlist_changes": [],
                "trades": [{"ticker": "AAPL", "status": "failed", "error": "Insufficient shares"}],
            },
        }
    )
    msgs = build_messages("CTX", history, "what now?")
    assert msgs[0] == {"role": "system", "content": SYSTEM_PROMPT}
    assert msgs[1] == {"role": "system", "content": "CTX"}
    assert msgs[-1] == {"role": "user", "content": "what now?"}
    middle = msgs[2:-1]
    assert len(middle) == HISTORY_LIMIT
    assert middle[0]["content"] == "m11"
    assert "Insufficient shares" in middle[-1]["content"]
    assert middle[-1]["role"] == "assistant"


def test_system_prompt_covers_guidance():
    p = SYSTEM_PROMPT.lower()
    assert "finally" in p and "ai trading assistant" in p
    assert "submitted" in p
    assert "watchlist" in p and "json" in p
