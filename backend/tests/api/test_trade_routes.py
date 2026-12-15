# backend/tests/api/test_trade_routes.py
"""POST /api/portfolio/trade over HTTP: status codes, validation and the Origin guard (D-01)."""

import pytest

from app.database import connect

TRADE = "/api/portfolio/trade"
JSON = {"Content-Type": "application/json"}


def buy(ticker: str = "AAPL", quantity: object = 10, side: str = "buy") -> dict[str, object]:
    return {"ticker": ticker, "side": side, "quantity": quantity}


def trade_count() -> int:
    with connect() as conn:
        return conn.execute("SELECT COUNT(*) FROM trades").fetchone()[0]


def assert_detail(resp, status: int) -> str:
    assert resp.status_code == status
    detail = resp.json()["detail"]
    assert isinstance(detail, str)
    return detail


@pytest.fixture
async def aapl(frozen_cache):
    """AAPL frozen at exactly 190.00."""
    frozen_cache.update("AAPL", 190.0, 190.0)
    return frozen_cache


# --- successful trades ---


async def test_buy_then_sell_return_the_trade_shape(client, aapl):
    resp = await client.post(TRADE, json=buy())
    assert resp.status_code == 200
    body = resp.json()
    assert set(body) == {"ticker", "side", "quantity", "price", "executed_at", "cash_balance"}
    assert body["ticker"] == "AAPL"
    assert body["side"] == "buy"
    assert body["quantity"] == 10
    assert body["price"] == 190.0
    assert body["cash_balance"] == 8100.0

    resp = await client.post(TRADE, json=buy(side="sell"))
    assert resp.status_code == 200
    assert resp.json()["cash_balance"] == 10000.0


async def test_smallest_quantity_is_accepted(client, aapl):
    resp = await client.post(TRADE, json=buy(quantity=0.0001))
    assert resp.status_code == 200
    assert resp.json()["quantity"] == 0.0001


# --- trade rejections: 400 ---


async def test_insufficient_cash(client, aapl):
    resp = await client.post(TRADE, json=buy(quantity=1000))
    assert assert_detail(resp, 400) == "Insufficient cash"
    assert trade_count() == 0


async def test_insufficient_shares(client, aapl):
    resp = await client.post(TRADE, json=buy(side="sell"))
    assert assert_detail(resp, 400) == "Insufficient shares"


async def test_no_cached_price(client, aapl):
    aapl.remove("AAPL")
    resp = await client.post(TRADE, json=buy())
    assert assert_detail(resp, 400) == "No price available for AAPL"


async def test_ticker_is_normalized_before_the_price_check(client, aapl):
    resp = await client.post(TRADE, json=buy(ticker=" brk.b "))
    assert assert_detail(resp, 400) == "No price available for BRK.B"


async def test_large_four_decimal_quantity_passes_validation(client, aapl):
    resp = await client.post(TRADE, json=buy(quantity=12345678.1234))
    assert assert_detail(resp, 400) == "Insufficient cash"


# --- malformed input: 422 ---


@pytest.mark.parametrize(
    "payload",
    [
        buy(quantity=0),
        buy(quantity=-1),
        buy(quantity=0.00001),
        buy(quantity=1.23456),
        buy(quantity=True),
        buy(quantity="10"),
        buy(side="BUY"),
        buy(side="hold"),
        buy(ticker="TOOLONG"),
        buy(ticker="a1"),
        {**buy(), "price": 1.0},
        buy(quantity=1e24),
        buy(quantity=1e24, side="sell"),
        buy(quantity=1e30),
        buy(quantity=1e30, side="sell"),
        buy(quantity=10**24),
        buy(quantity=1000000000.0001),
    ],
    ids=[
        "zero",
        "negative",
        "five-decimals",
        "1.23456",
        "true",
        "string",
        "BUY",
        "hold",
        "TOOLONG",
        "a1",
        "extra-key",
        "oversize-1e24-buy",
        "oversize-1e24-sell",
        "oversize-1e30-buy",
        "oversize-1e30-sell",
        "oversize-int-1e24",
        "oversize-one-step-above-cap",
    ],
)
async def test_malformed_trades_are_422(client, aapl, payload):
    resp = await client.post(TRADE, json=payload)
    assert_detail(resp, 422)
    assert trade_count() == 0


@pytest.mark.parametrize("raw", ["1e-5", "NaN", "Infinity"])
async def test_non_json_encoder_quantities_are_422(client, aapl, raw):
    content = f'{{"ticker": "AAPL", "side": "buy", "quantity": {raw}}}'.encode()
    resp = await client.post(TRADE, content=content, headers=JSON)
    detail = assert_detail(resp, 422)
    assert detail.startswith("quantity: ")
    assert trade_count() == 0


# --- the quantity cap (CR-01) ---


@pytest.mark.parametrize("side", ["buy", "sell"])
@pytest.mark.parametrize("quantity", [1e24, 1e30], ids=["oversize-1e24", "oversize-1e30"])
async def test_oversize_quantity_is_422_naming_the_quantity(client, aapl, side, quantity):
    resp = await client.post(TRADE, json=buy(quantity=quantity, side=side))
    detail = assert_detail(resp, 422)
    assert detail.startswith("quantity: ")
    assert trade_count() == 0

    after = await client.post(TRADE, json=buy(quantity=1))
    assert after.status_code == 200


@pytest.mark.parametrize(
    ("quantity", "side", "message"),
    [
        (1000000000, "buy", "Insufficient cash"),
        (1000000000, "sell", "Insufficient shares"),
        (999999999.9999, "buy", "Insufficient cash"),
        (999999999.9999, "sell", "Insufficient shares"),
    ],
    ids=["cap-buy", "cap-sell", "below-cap-buy", "below-cap-sell"],
)
async def test_quantity_at_the_cap_passes_validation(client, aapl, quantity, side, message):
    resp = await client.post(TRADE, json=buy(quantity=quantity, side=side))
    assert assert_detail(resp, 400) == message
    assert trade_count() == 0


# --- the same-origin guard (D-01) ---


@pytest.mark.parametrize("origin", ["https://evil.example", "null", "http://test.evil.example"])
async def test_cross_origin_trade_is_rejected_and_changes_nothing(client, aapl, origin):
    resp = await client.post(TRADE, json=buy(), headers={"Origin": origin})
    assert assert_detail(resp, 403) == "Cross-origin request rejected"
    assert trade_count() == 0


async def test_same_origin_trade_is_allowed(client, aapl):
    resp = await client.post(TRADE, json=buy(), headers={"Origin": "http://test"})
    assert resp.status_code == 200
    assert trade_count() == 1


async def test_trade_without_an_origin_header_is_allowed(client, aapl):
    resp = await client.post(TRADE, json=buy())
    assert resp.status_code == 200


async def test_configured_origin_is_allowed(client, aapl, monkeypatch):
    monkeypatch.setenv("FINALLY_ALLOWED_ORIGINS", " http://localhost:3000/ , http://x.example")
    resp = await client.post(TRADE, json=buy(), headers={"Origin": "http://localhost:3000"})
    assert resp.status_code == 200
    other = await client.post(TRADE, json=buy(), headers={"Origin": "http://localhost:4000"})
    assert assert_detail(other, 403) == "Cross-origin request rejected"


async def test_reads_are_not_guarded(client):
    resp = await client.get("/api/health", headers={"Origin": "https://evil.example"})
    assert resp.status_code == 200
    assert resp.json() == {"status": "ok"}
