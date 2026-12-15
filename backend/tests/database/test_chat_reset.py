from app.database import (
    DEFAULT_WATCHLIST,
    add_chat_message,
    add_watchlist,
    apply_trade,
    connect,
    get_cash,
    get_chat_messages,
    get_history,
    get_positions,
    get_trades,
    get_watchlist_tickers,
    record_snapshot,
    remove_watchlist,
    reset_user,
)

ACTIONS = {
    "watchlist_changes": [{"ticker": "PYPL", "action": "add", "status": "executed", "error": None}],
    "trades": [
        {"ticker": "AAPL", "side": "buy", "quantity": 10, "price": None,
         "status": "failed", "error": "Insufficient cash"}
    ],
}


def test_chat_round_trip_with_actions(db_path):
    user = add_chat_message("user", "buy AAPL")
    assert user["actions"] is None and user["created_at"].endswith("Z")
    reply = add_chat_message("assistant", "Buying.", ACTIONS)
    assert reply == {
        "role": "assistant", "content": "Buying.", "actions": ACTIONS,
        "created_at": reply["created_at"],
    }
    assert get_chat_messages() == [user, reply]
    with connect() as conn:
        raw = conn.execute("SELECT actions FROM chat_messages ORDER BY id").fetchall()
    assert raw[0][0] is None and isinstance(raw[1][0], str)


def test_chat_limit_returns_last_n_oldest_first(db_path):
    for i in range(25):
        add_chat_message("user" if i % 2 == 0 else "assistant", f"m{i}")
    last = get_chat_messages(limit=20)
    assert [m["content"] for m in last] == [f"m{i}" for i in range(5, 25)]
    assert get_chat_messages(limit=0) == []
    assert len(get_chat_messages()) == 25


def test_reset_restores_initial_state(db_path):
    apply_trade("AAPL", "buy", 10, 100.0)
    add_watchlist("PYPL")
    remove_watchlist("NFLX")
    record_snapshot(12345.0)
    add_chat_message("user", "hi")

    reset_user()

    assert get_cash() == 10000.0
    assert get_positions() == [] and get_trades() == []
    assert get_chat_messages() == []
    assert sorted(get_watchlist_tickers()) == sorted(DEFAULT_WATCHLIST)
    [snap] = get_history()
    assert snap["total_value"] == 10000.0


def test_reset_is_atomic(db_path, monkeypatch):
    apply_trade("AAPL", "buy", 10, 100.0)
    import app.database.chat as chat

    monkeypatch.setattr(chat, "DEFAULT_WATCHLIST", ("AAPL", "AAPL"))  # PK clash mid-reset
    try:
        reset_user()
    except Exception:
        pass
    else:
        raise AssertionError("expected an integrity error")
    assert get_positions()[0]["ticker"] == "AAPL"
    assert get_cash() == 9000.0
