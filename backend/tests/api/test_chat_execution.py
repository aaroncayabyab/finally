# backend/tests/api/test_chat_execution.py
"""How a reply's actions execute: caps, order, independence and the D-3 invariant.

PLAN.md §9 "Auto-Execution", CHAT-04 and CHAT-08. Each test replaces the app's chat
service with one whose client returns a fixed LLMReply, then posts to /api/chat.
"""

import json
import math

import pytest

import app.services.chat as chat_module
import app.services.portfolio as portfolio_module
from app.database import DEFAULT_USER, connect
from app.llm import LLMReply, LLMTrade, LLMWatchlistChange
from app.services.chat import ChatService

CHAT = "/api/chat"
TRADE = "/api/portfolio/trade"
DECIMALS_ERROR = "quantity: Quantity can have at most 4 decimal places"
# The cap texts are part of the stored and returned contract (CHAT-08), so they are
# spelled out here rather than imported.
TRADE_CAP_ERROR = "Not executed: at most 10 trades per reply"
WATCHLIST_CAP_ERROR = "Not executed: at most 10 watchlist changes per reply"


class FixedClient:
    """A model that always returns one prepared reply."""

    def __init__(self, reply: LLMReply) -> None:
        self._reply = reply

    def ensure_available(self) -> None:
        pass

    async def complete(self, messages: list[dict[str, str]]) -> LLMReply:
        return self._reply.model_copy(deep=True)


def use_reply(app, trades=(), watchlist=(), message: str = "Submitting.") -> None:
    reply = LLMReply(message=message, trades=list(trades), watchlist_changes=list(watchlist))
    app.state.chat_service = ChatService(app.state.portfolio, FixedClient(reply))


async def send(client) -> dict:
    resp = await client.post(CHAT, json={"message": "go"})
    assert resp.status_code == 200
    return resp.json()["actions"]


def buy(ticker: str, quantity: float) -> LLMTrade:
    return LLMTrade(ticker=ticker, side="buy", quantity=quantity)


def sell(ticker: str, quantity: float) -> LLMTrade:
    return LLMTrade(ticker=ticker, side="sell", quantity=quantity)


def add(ticker: str) -> LLMWatchlistChange:
    return LLMWatchlistChange(ticker=ticker, action="add")


def trade_rows() -> list[tuple]:
    with connect() as conn:
        rows = conn.execute("SELECT ticker, side, quantity, price FROM trades ORDER BY id")
        return [tuple(r) for r in rows]


def cash() -> float:
    with connect() as conn:
        return conn.execute(
            "SELECT cash_balance FROM users_profile WHERE id = ?", (DEFAULT_USER,)
        ).fetchone()[0]


def avg_cost(ticker: str) -> float | None:
    with connect() as conn:
        row = conn.execute("SELECT avg_cost FROM positions WHERE ticker = ?", (ticker,)).fetchone()
    return row[0] if row else None


def stored_actions() -> str:
    """The raw JSON of the newest assistant row."""
    with connect() as conn:
        return conn.execute(
            "SELECT actions FROM chat_messages WHERE role = 'assistant' ORDER BY id DESC LIMIT 1"
        ).fetchone()[0]


@pytest.fixture
async def prices(frozen_cache):
    """AAPL at 10.00 and MSFT at 400.00, frozen."""
    frozen_cache.update("AAPL", 10.0, 10.0)
    frozen_cache.update("MSFT", 400.0, 400.0)
    return frozen_cache


# --- caps (CHAT-08) ---


def test_the_caps_are_ten():
    assert chat_module.MAX_TRADES_PER_REPLY == 10
    assert chat_module.MAX_WATCHLIST_CHANGES_PER_REPLY == 10
    assert chat_module.TRADE_CAP_ERROR == TRADE_CAP_ERROR
    assert chat_module.WATCHLIST_CAP_ERROR == WATCHLIST_CAP_ERROR


async def test_fifteen_trades_attempt_ten_and_fail_five(client, running_app, prices):
    use_reply(running_app, trades=[buy("AAPL", i) for i in range(1, 16)])
    trades = (await send(client))["trades"]
    assert [t["quantity"] for t in trades] == [float(i) for i in range(1, 16)]
    assert [t["status"] for t in trades] == ["executed"] * 10 + ["failed"] * 5
    assert all(t["error"] is None and t["price"] == 10.0 for t in trades[:10])
    assert trades[10:] == [
        {
            "ticker": "AAPL",
            "side": "buy",
            "quantity": float(i),
            "price": None,
            "status": "failed",
            "error": TRADE_CAP_ERROR,
        }
        for i in range(11, 16)
    ]
    assert len(trade_rows()) == 10
    assert cash() == 10000.0 - 55 * 10.0


async def test_twelve_watchlist_changes_attempt_ten_and_fail_two(client, running_app, prices):
    tickers = ["PYPL", "SHOP", "UBER", "ABNB", "SNOW", "CRM", "ORCL", "INTC", "AMD", "QCOM"]
    tickers += ["IBM", "CSCO"]
    use_reply(running_app, watchlist=[add(t) for t in tickers])
    changes = (await send(client))["watchlist_changes"]
    assert [c["ticker"] for c in changes] == tickers
    assert [c["status"] for c in changes] == ["executed"] * 10 + ["failed"] * 2
    assert changes[10:] == [
        {"ticker": t, "action": "add", "status": "failed", "error": WATCHLIST_CAP_ERROR}
        for t in ("IBM", "CSCO")
    ]
    watched = [t["ticker"] for t in (await client.get("/api/watchlist")).json()["tickers"]]
    assert set(tickers[:10]) <= set(watched)
    assert not {"IBM", "CSCO"} & set(watched)


async def test_an_invalid_item_inside_the_cap_still_uses_a_slot(client, running_app, prices):
    trades = [buy("AAPL", 1)] * 2 + [buy("AAPL", -1)] + [buy("AAPL", 1)] * 9
    use_reply(running_app, trades=trades)
    result = (await send(client))["trades"]
    assert [t["status"] for t in result] == ["executed"] * 2 + ["failed"] + ["executed"] * 7 + [
        "failed"
    ] * 2
    assert result[2]["error"] == "quantity: Input should be greater than 0"
    assert [t["error"] for t in result[10:]] == [TRADE_CAP_ERROR] * 2
    assert len(trade_rows()) == 9


async def test_items_past_the_cap_are_failed_even_when_invalid(client, running_app, prices):
    trades = [buy("AAPL", 1)] * 10 + [buy("  some very long name ", math.nan), buy("AAPL", -1)]
    watchlist = [add("PYPL")] * 10 + [add(" not a ticker!! ")]
    use_reply(running_app, trades=trades, watchlist=watchlist)
    actions = await send(client)
    assert actions["trades"][10:] == [
        {
            "ticker": "SOME VERY LO",
            "side": "buy",
            "quantity": None,
            "price": None,
            "status": "failed",
            "error": TRADE_CAP_ERROR,
        },
        {
            "ticker": "AAPL",
            "side": "buy",
            "quantity": -1.0,
            "price": None,
            "status": "failed",
            "error": TRADE_CAP_ERROR,
        },
    ]
    assert actions["watchlist_changes"][10] == {
        "ticker": "NOT A TICKER",
        "action": "add",
        "status": "failed",
        "error": WATCHLIST_CAP_ERROR,
    }
    stored = stored_actions()
    assert "NaN" not in stored
    assert json.loads(stored) == actions


# --- order (edge CHAT-04 ordering) ---


async def test_results_list_watchlist_first_then_trades_in_reply_order(client, running_app, prices):
    use_reply(
        running_app,
        trades=[buy("MSFT", 1), buy("AAPL", 2), sell("AAPL", 1)],
        watchlist=[add("PYPL"), LLMWatchlistChange(ticker="ZZZZ", action="remove"), add("SHOP")],
    )
    actions = await send(client)
    assert list(actions) == ["watchlist_changes", "trades"]
    assert [(c["ticker"], c["action"]) for c in actions["watchlist_changes"]] == [
        ("PYPL", "add"),
        ("ZZZZ", "remove"),
        ("SHOP", "add"),
    ]
    assert [(t["ticker"], t["side"]) for t in actions["trades"]] == [
        ("MSFT", "buy"),
        ("AAPL", "buy"),
        ("AAPL", "sell"),
    ]
    assert trade_rows() == [("MSFT", "buy", 1.0, 400.0), ("AAPL", "buy", 2.0, 10.0)] + [
        ("AAPL", "sell", 1.0, 10.0)
    ]
    stored = stored_actions()
    assert stored.index('"watchlist_changes"') < stored.index('"trades"')
    assert json.loads(stored) == actions


# --- independence (PLAN.md §9: one failure never stops the rest) ---


async def test_a_failed_trade_does_not_stop_the_next(client, running_app, prices):
    use_reply(running_app, trades=[buy("AAPL", 1000000), buy("MSFT", 1)])
    first, second = (await send(client))["trades"]
    assert (first["status"], first["error"], first["price"]) == (
        "failed",
        "Insufficient cash",
        None,
    )
    assert (second["status"], second["price"]) == ("executed", 400.0)
    assert trade_rows() == [("MSFT", "buy", 1.0, 400.0)]


async def test_an_unexpected_error_fails_one_trade_only(client, running_app, prices, monkeypatch):
    original = portfolio_module._trade_unit

    def flaky_unit(ticker, *args, **kwargs):
        if ticker == "MSFT":
            raise RuntimeError("disk on fire")
        return original(ticker, *args, **kwargs)

    monkeypatch.setattr(portfolio_module, "_trade_unit", flaky_unit)
    use_reply(running_app, trades=[buy("MSFT", 1), buy("AAPL", 1)])
    first, second = (await send(client))["trades"]
    assert (first["status"], first["error"]) == ("failed", "Internal error")
    assert "disk on fire" not in stored_actions()
    assert second["status"] == "executed"
    assert trade_rows() == [("AAPL", "buy", 1.0, 10.0)]


# --- adjacency (edge CHAT-04 adjacency) ---


async def test_add_then_buy_in_one_reply_fills_at_the_new_price(client, running_app):
    """The simulator keeps running: the add prices PYPL before the trades run."""
    assert running_app.state.price_cache.get("PYPL") is None
    use_reply(running_app, trades=[buy("PYPL", 5)], watchlist=[add("PYPL")])
    actions = await send(client)
    assert actions["watchlist_changes"][0]["status"] == "executed"
    (filled,) = actions["trades"]
    assert filled["status"] == "executed"
    assert filled["error"] is None
    assert isinstance(filled["price"], float) and filled["price"] > 0
    assert trade_rows() == [("PYPL", "buy", 5.0, filled["price"])]


async def test_two_trades_on_one_ticker_run_one_after_the_other(client, running_app, prices):
    use_reply(running_app, trades=[buy("AAPL", 10), sell("AAPL", 10)])
    trades = (await send(client))["trades"]
    assert [t["status"] for t in trades] == ["executed", "executed"]
    assert avg_cost("AAPL") is None
    assert cash() == 10000.0
    positions = (await client.get("/api/portfolio")).json()["positions"]
    assert "AAPL" not in {p["ticker"] for p in positions}


# --- per-action validation errors (D-3, Pitfall 6) ---


@pytest.mark.parametrize(
    ("trade", "error"),
    [
        (buy("apple inc", 1), "ticker: Invalid ticker: 'apple inc'"),
        (buy("AAPL", 0.12345), DECIMALS_ERROR),
        (buy("AAPL", -1), "quantity: Input should be greater than 0"),
        (buy("AAPL", 0), "quantity: Input should be greater than 0"),
    ],
    ids=["ticker", "five-decimals", "negative", "zero"],
)
async def test_invalid_values_fail_with_a_readable_error(client, running_app, prices, trade, error):
    use_reply(running_app, trades=[trade, buy("AAPL", 1)])
    first, second = (await send(client))["trades"]
    assert (first["status"], first["error"], first["price"]) == ("failed", error, None)
    assert second["status"] == "executed"


async def test_removing_an_unwatched_ticker_fails_with_its_reason(client, running_app, prices):
    use_reply(running_app, watchlist=[LLMWatchlistChange(ticker="zzzz", action="remove")])
    (change,) = (await send(client))["watchlist_changes"]
    assert change == {
        "ticker": "ZZZZ",
        "action": "remove",
        "status": "failed",
        "error": "ZZZZ is not on the watchlist",
    }


# --- the AI trade equals the manual trade (D-3, assumption-delta invariant) ---


async def test_an_ai_buy_writes_what_a_manual_buy_writes(client, running_app, frozen_cache):
    frozen_cache.update("AAPL", 190.0, 190.0)

    use_reply(running_app, trades=[buy("AAPL", 3)])
    assert (await send(client))["trades"][0]["status"] == "executed"
    ai = (trade_rows(), 10000.0 - cash(), avg_cost("AAPL"))

    assert (await client.post("/api/portfolio/reset")).status_code == 200
    assert trade_rows() == [] and cash() == 10000.0

    resp = await client.post(TRADE, json={"ticker": "AAPL", "side": "buy", "quantity": 3})
    assert resp.status_code == 200
    manual = (trade_rows(), 10000.0 - cash(), avg_cost("AAPL"))

    assert ai == manual == ([("AAPL", "buy", 3.0, 190.0)], 570.0, 190.0)


async def test_both_paths_reject_five_decimals_with_one_message(client, running_app, prices):
    use_reply(running_app, trades=[buy("AAPL", 1.23456)])
    (ai,) = (await send(client))["trades"]
    resp = await client.post(TRADE, json={"ticker": "AAPL", "side": "buy", "quantity": 1.23456})
    assert resp.status_code == 422
    assert ai["error"] == resp.json()["detail"] == DECIMALS_ERROR
    assert trade_rows() == []
