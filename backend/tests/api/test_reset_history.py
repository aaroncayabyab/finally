# backend/tests/api/test_reset_history.py
"""POST /api/portfolio/reset and GET /api/portfolio/history over HTTP (PLAN.md §8).

Reset wipes the account back to the seeded state in one transaction with one starting
snapshot, behind the same-origin guard (D-01). History returns at most 500 snapshots,
oldest first, spread evenly by time and always including the first and latest.
"""

import asyncio
from datetime import UTC, datetime, timedelta

import pytest

from app.database import DEFAULT_USER, DEFAULT_WATCHLIST, connect, get_watchlist_tickers
from app.database import transaction as db_transaction

RESET = "/api/portfolio/reset"
HISTORY = "/api/portfolio/history"
TRADE = "/api/portfolio/trade"


def buy(ticker: str, quantity: float = 1) -> dict[str, object]:
    return {"ticker": ticker, "side": "buy", "quantity": quantity}


def iso(moment: datetime) -> str:
    """The database timestamp format: seconds, UTC, Z suffix."""
    return moment.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def count(table: str) -> int:
    with connect() as conn:
        return conn.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0]


def account() -> tuple[float, list[tuple], list[tuple]]:
    """(cash, positions, trades) for before/after comparisons."""
    with connect() as conn:
        cash = conn.execute(
            "SELECT cash_balance FROM users_profile WHERE id = ?", (DEFAULT_USER,)
        ).fetchone()[0]
        positions = conn.execute(
            "SELECT ticker, quantity, avg_cost FROM positions ORDER BY ticker"
        ).fetchall()
        trades = conn.execute("SELECT ticker, side, quantity, price FROM trades").fetchall()
    return cash, [tuple(r) for r in positions], [tuple(r) for r in trades]


def add_chat_messages() -> None:
    with db_transaction() as conn:
        conn.executemany(
            "INSERT INTO chat_messages (user_id, role, content, actions, created_at) "
            "VALUES (?, ?, ?, ?, ?)",
            [
                (DEFAULT_USER, "user", "buy 1 AAPL", None, "2026-12-11T15:30:00Z"),
                (
                    DEFAULT_USER,
                    "assistant",
                    "Buying 1 share of AAPL.",
                    "{}",
                    "2026-12-11T15:30:01Z",
                ),
            ],
        )


def insert_snapshots(stamps: list[str]) -> None:
    with db_transaction() as conn:
        conn.executemany(
            "INSERT INTO portfolio_snapshots (user_id, total_value, recorded_at) VALUES (?, ?, ?)",
            [(DEFAULT_USER, 10000.0 + i, stamp) for i, stamp in enumerate(stamps)],
        )


@pytest.fixture
async def aapl(frozen_cache):
    """AAPL frozen at exactly 190.00."""
    frozen_cache.update("AAPL", 190.0, 190.0)
    return frozen_cache


# --- reset ---


async def test_reset_restores_the_seeded_account(client, aapl, running_app):
    assert (await client.post("/api/watchlist", json={"ticker": "PYPL"})).status_code == 200
    assert (await client.delete("/api/watchlist/TSLA")).status_code == 204
    assert (await client.post(TRADE, json=buy("AAPL", 10))).status_code == 200
    assert (await client.post(TRADE, json=buy("PYPL", 2))).status_code == 200
    add_chat_messages()
    assert count("trades") == 2 and count("chat_messages") == 2

    resp = await client.post(RESET)

    assert resp.status_code == 200
    assert resp.json() == {
        "cash_balance": 10000.0,
        "total_value": 10000.0,
        "unrealized_pnl": 0.0,
        "positions": [],
    }
    assert count("positions") == 0
    assert count("trades") == 0
    assert count("chat_messages") == 0
    with connect() as conn:
        snaps = conn.execute("SELECT total_value FROM portfolio_snapshots").fetchall()
    assert [r[0] for r in snaps] == [10000.0]
    assert get_watchlist_tickers() == list(DEFAULT_WATCHLIST)
    assert running_app.state.market_source.get_tickers() == set(DEFAULT_WATCHLIST)


async def test_reset_leaves_market_data_running(client, aapl):
    resp = await client.post(RESET)
    assert resp.status_code == 200
    assert aapl.get_price("AAPL") == 190.0


async def test_cross_origin_reset_is_rejected_and_changes_nothing(client, aapl):
    assert (await client.post(TRADE, json=buy("AAPL", 10))).status_code == 200
    before = account(), count("portfolio_snapshots"), get_watchlist_tickers()

    resp = await client.post(RESET, headers={"Origin": "https://evil.example"})

    assert resp.status_code == 403
    assert resp.json() == {"detail": "Cross-origin request rejected"}
    assert (account(), count("portfolio_snapshots"), get_watchlist_tickers()) == before


async def test_a_trade_racing_a_reset_lands_entirely_before_or_after_it(client, aapl):
    wiped = (10000.0, [], [])
    survived = (9810.0, [("AAPL", 1.0, 190.0)], [("AAPL", "buy", 1.0, 190.0)])
    for round_number in range(10):
        trade = client.post(TRADE, json=buy("AAPL"))
        reset = client.post(RESET)
        pair = (trade, reset) if round_number % 2 == 0 else (reset, trade)
        responses = await asyncio.gather(*pair)

        assert all(r.status_code == 200 for r in responses)
        assert account() in (wiped, survived)


# --- history ---


async def test_history_is_empty_on_a_fresh_account(client):
    resp = await client.get(HISTORY)
    assert resp.status_code == 200
    assert resp.json() == {"snapshots": []}


async def test_history_after_one_trade_has_one_point(client, aapl):
    trade = await client.post(TRADE, json=buy("AAPL", 10))

    resp = await client.get(HISTORY)

    assert resp.status_code == 200
    assert resp.json() == {
        "snapshots": [{"total_value": 10000.0, "recorded_at": trade.json()["executed_at"]}]
    }


async def test_history_is_capped_at_500_points_spaced_by_time(client):
    now = datetime.now(UTC).replace(microsecond=0)
    older = [now - timedelta(days=30) + timedelta(days=29) * i / 500 for i in range(500)]
    recent = [now - timedelta(seconds=3600 - 2 * i) for i in range(1500)]
    stamps = [iso(t) for t in older + recent]
    assert len(set(stamps)) == 2000
    insert_snapshots(stamps)

    resp = await client.get(HISTORY)

    assert resp.status_code == 200
    points = resp.json()["snapshots"]
    assert 2 <= len(points) <= 500
    assert all(set(p) == {"total_value", "recorded_at"} for p in points)
    recorded = [p["recorded_at"] for p in points]
    assert recorded == sorted(set(recorded))  # strictly ascending
    assert recorded[0] == min(stamps)
    assert recorded[-1] == max(stamps)
    # Spaced by time, not by row count: most points fall in the 29 older days, although
    # three quarters of the rows are from the last hour.
    last_hour = sum(1 for r in recorded if r >= iso(now - timedelta(hours=1)))
    assert last_hour < len(points) / 2
