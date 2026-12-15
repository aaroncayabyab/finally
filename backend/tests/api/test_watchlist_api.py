"""Watchlist routes: CRUD, status codes and shapes."""

from app.database import DEFAULT_WATCHLIST


async def test_get_watchlist(client):
    resp = await client.get("/api/watchlist")
    assert resp.status_code == 200
    tickers = resp.json()["tickers"]
    assert sorted(t["ticker"] for t in tickers) == sorted(DEFAULT_WATCHLIST)
    assert all(set(t) == {"ticker", "price", "previous_price", "reference_price"} for t in tickers)
    assert all(t["price"] is not None for t in tickers)


async def test_add_returns_the_entry_and_is_a_noop_when_present(client, source):
    resp = await client.post("/api/watchlist", json={"ticker": "pypl"})
    assert resp.status_code == 200
    assert resp.json() == {
        "ticker": "PYPL",
        "price": 70.0,
        "previous_price": 70.0,
        "reference_price": 70.0,
    }
    again = await client.post("/api/watchlist", json={"ticker": "PYPL"})
    assert again.status_code == 200 and again.json()["ticker"] == "PYPL"
    tickers = [t["ticker"] for t in (await client.get("/api/watchlist")).json()["tickers"]]
    assert tickers.count("PYPL") == 1
    assert "PYPL" in source.get_tickers()


async def test_add_unpriced_ticker_has_null_prices(client):
    resp = await client.post("/api/watchlist", json={"ticker": "ZZZZ"})
    assert resp.status_code == 200 and resp.json()["price"] is None


async def test_add_invalid_ticker_is_422(client):
    for body in ({"ticker": "123"}, {"ticker": ""}, {"ticker": None}, {}):
        resp = await client.post("/api/watchlist", json=body)
        assert resp.status_code == 422, body
        assert isinstance(resp.json()["detail"], str)


async def test_delete(client, source):
    resp = await client.delete("/api/watchlist/aapl")
    assert resp.status_code == 204 and resp.content == b""
    tickers = [t["ticker"] for t in (await client.get("/api/watchlist")).json()["tickers"]]
    assert "AAPL" not in tickers and "AAPL" not in source.get_tickers()


async def test_delete_absent_is_404(client):
    resp = await client.delete("/api/watchlist/PYPL")
    assert resp.status_code == 404
    assert resp.json() == {"detail": "PYPL is not on the watchlist"}


async def test_delete_invalid_is_422(client):
    resp = await client.delete("/api/watchlist/12345")
    assert resp.status_code == 422 and isinstance(resp.json()["detail"], str)
