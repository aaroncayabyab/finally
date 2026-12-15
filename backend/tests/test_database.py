import asyncio
import logging
import sqlite3

import pytest

from app import database
from app.database import (
    DEFAULT_WATCHLIST,
    connect,
    get_position_tickers,
    get_watchlist_tickers,
    init_db,
    transaction,
    utc_now_iso,
)

TABLES = {
    "users_profile",
    "watchlist",
    "positions",
    "trades",
    "portfolio_snapshots",
    "chat_messages",
}


def test_fresh_database_is_created_and_seeded(db_path):
    assert db_path.exists()
    with connect() as conn:
        tables = {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        profile = conn.execute("SELECT id, cash_balance FROM users_profile").fetchall()
    assert TABLES <= tables
    assert [tuple(r) for r in profile] == [("default", 10000.0)]
    assert get_watchlist_tickers() == list(DEFAULT_WATCHLIST)  # PLAN.md order, not a set
    assert get_position_tickers() == []


def test_init_is_idempotent_and_never_reseeds(db_path):
    with connect() as conn:
        conn.execute("DELETE FROM watchlist WHERE ticker != 'AAPL'")
        conn.execute("UPDATE users_profile SET cash_balance = 5.0")
    init_db()
    init_db()
    assert get_watchlist_tickers() == ["AAPL"]
    with connect() as conn:
        assert conn.execute("SELECT cash_balance FROM users_profile").fetchone()[0] == 5.0


def test_missing_tables_are_recreated(db_path):
    with connect() as conn:
        conn.execute("DROP TABLE chat_messages")
    init_db()
    with connect() as conn:
        conn.execute("SELECT * FROM chat_messages").fetchall()


def test_position_tickers(db_path):
    with connect() as conn:
        conn.execute(
            "INSERT INTO positions (ticker, quantity, avg_cost, updated_at) VALUES (?, ?, ?, ?)",
            ("PYPL", 1.5, 70.0, utc_now_iso()),
        )
    assert get_position_tickers() == ["PYPL"]


def test_connect_rolls_back_on_error(db_path):
    try:
        with connect() as conn:
            conn.execute("DELETE FROM watchlist")
            raise RuntimeError("boom")
    except RuntimeError:
        pass
    assert len(get_watchlist_tickers()) == 10


def test_trade_side_is_checked(db_path):
    with connect() as conn:
        try:
            conn.execute(
                "INSERT INTO trades (ticker, side, quantity, price, executed_at) "
                "VALUES ('AAPL', 'hold', 1, 1, 'x')"
            )
        except sqlite3.IntegrityError:
            return
    raise AssertionError("side 'hold' was accepted")


def test_timestamps_are_iso_utc():
    ts = utc_now_iso()
    assert ts.endswith("Z") and "T" in ts and len(ts) == 20


def test_default_path_is_top_level_db_folder_outside_docker():
    # backend/db does not exist in a checkout, so the repo's db/ folder is used
    assert database._default_db_path().parent.name == "db"
    assert database._default_db_path().parent.parent.name != "backend"


def test_same_second_watchlist_adds_keep_insertion_order(db_path):
    now = utc_now_iso()
    with connect() as conn:
        conn.execute("DELETE FROM watchlist")
        conn.execute("INSERT INTO watchlist (ticker, added_at) VALUES ('ZZZZ', ?)", (now,))
        conn.execute("INSERT INTO watchlist (ticker, added_at) VALUES ('AAAA', ?)", (now,))
    assert get_watchlist_tickers() == ["ZZZZ", "AAAA"]


def test_seed_defaults_restores_cash_and_plan_order_watchlist(db_path):
    with connect() as conn:
        conn.execute("DELETE FROM watchlist")
        conn.execute("UPDATE users_profile SET cash_balance = 5.0")
    with transaction() as conn:
        database.seed_defaults(conn, utc_now_iso())
    with connect() as conn:
        assert conn.execute("SELECT cash_balance FROM users_profile").fetchone()[0] == 10000.0
    assert get_watchlist_tickers() == list(DEFAULT_WATCHLIST)


def test_schema_version_is_stamped(db_path):
    with connect() as conn:
        assert conn.execute("PRAGMA user_version").fetchone()[0] == 1


def test_finally_db_path_overrides_the_location(tmp_path, monkeypatch):
    custom = tmp_path / "elsewhere" / "custom.db"
    monkeypatch.setenv("FINALLY_DB_PATH", str(custom))
    assert database._resolve_db_path() == custom
    monkeypatch.setenv("FINALLY_DB_PATH", "   ")
    assert database._resolve_db_path() == database._default_db_path()


def test_every_test_is_isolated_from_the_developer_database(tmp_path):
    # No db_path fixture here: the autouse isolation alone must redirect DB_PATH.
    assert database.DB_PATH.is_relative_to(tmp_path)


async def test_transaction_in_a_worker_thread_uses_the_patched_path(db_path):
    def add_ticker() -> None:
        with transaction() as conn:
            conn.execute(
                "INSERT INTO watchlist (ticker, added_at) VALUES ('PYPL', ?)", (utc_now_iso(),)
            )

    await asyncio.to_thread(add_ticker)
    with sqlite3.connect(db_path) as conn:
        rows = conn.execute("SELECT ticker FROM watchlist WHERE ticker = 'PYPL'").fetchall()
    assert rows == [("PYPL",)]


def test_transaction_rolls_back_every_statement_on_error(db_path):
    with pytest.raises(RuntimeError):
        with transaction() as conn:
            conn.execute("DELETE FROM watchlist")
            conn.execute("UPDATE users_profile SET cash_balance = 0")
            raise RuntimeError("boom")
    assert get_watchlist_tickers() == list(DEFAULT_WATCHLIST)
    with connect() as conn:
        assert conn.execute("SELECT cash_balance FROM users_profile").fetchone()[0] == 10000.0


def test_init_db_logs_the_database_path(tmp_path, caplog):
    path = tmp_path / "logged.db"
    with caplog.at_level(logging.INFO, logger="app.database"):
        init_db(path)
    assert [r.getMessage() for r in caplog.records if r.name == "app.database"] == [
        f"Database: {path}"
    ]
