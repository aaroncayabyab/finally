import sqlite3

from app import database
from app.database import (
    DEFAULT_WATCHLIST,
    connect,
    get_position_tickers,
    get_watchlist_tickers,
    init_db,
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
    assert set(get_watchlist_tickers()) == set(DEFAULT_WATCHLIST)
    assert len(get_watchlist_tickers()) == 10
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


def test_db_path_env_override(tmp_path, monkeypatch):
    import importlib

    target = tmp_path / "custom.db"
    monkeypatch.setenv("FINALLY_DB_PATH", str(target))
    try:
        importlib.reload(database)
        assert target == database.DB_PATH
    finally:
        monkeypatch.delenv("FINALLY_DB_PATH")
        importlib.reload(database)
    assert database.DB_PATH == database._default_db_path()
