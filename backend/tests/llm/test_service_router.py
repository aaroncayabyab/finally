"""Chat execution and endpoints. Service functions are faked here; see test_integration.py."""

import httpx
import pytest
from fastapi import FastAPI

from app.database import TradeRejected
from app.llm import service
from app.llm.client import LLMFailed, LLMTimeout, LLMUnavailable
from app.llm.router import router
from app.llm.schema import ChatResponse, TradeRequest, WatchlistChange
from app.services.watchlist import NotOnWatchlist


class FakeServices:
    """Records calls in order; tickers in `fail` raise the mapped exception."""

    def __init__(self, monkeypatch, fail=None):
        self.calls: list[tuple] = []
        self.fail = fail or {}
        self.stored: list[tuple] = []
        monkeypatch.setattr(service, "add_to_watchlist", self.add)
        monkeypatch.setattr(service, "remove_from_watchlist", self.remove)
        monkeypatch.setattr(service, "execute_trade", self.trade)
        monkeypatch.setattr(service, "add_chat_message", self.store)
        monkeypatch.setattr(service, "get_chat_messages", lambda limit=None: [])
        monkeypatch.setattr(service, "get_watchlist_tickers", lambda: [])
        monkeypatch.setattr(
            service,
            "portfolio_view",
            lambda cache: {
                "cash_balance": 1,
                "total_value": 1,
                "unrealized_pnl": 0,
                "positions": [],
            },
        )

    def _maybe_fail(self, key):
        if key in self.fail:
            raise self.fail[key]

    async def add(self, ticker, cache, source):
        self.calls.append(("add", ticker))
        self._maybe_fail(ticker)
        return {
            "ticker": ticker.upper(),
            "price": None,
            "previous_price": None,
            "reference_price": None,
        }

    async def remove(self, ticker, source):
        self.calls.append(("remove", ticker))
        self._maybe_fail(ticker)

    async def trade(self, ticker, side, quantity, cache, source):
        self.calls.append((side, ticker, quantity))
        self._maybe_fail(ticker)
        return {
            "ticker": ticker.upper(),
            "side": side,
            "quantity": quantity,
            "price": 100.0,
            "executed_at": "2026-12-11T15:30:00Z",
            "cash_balance": 9000.0,
        }

    def store(self, role, content, actions):
        self.stored.append((role, content, actions))
        return {
            "role": role,
            "content": content,
            "actions": actions,
            "created_at": "2026-12-11T15:30:00Z",
        }


def _response(trades=(), changes=()):
    return ChatResponse(
        message="ok",
        trades=[TradeRequest(ticker=t, side=s, quantity=q) for t, s, q in trades],
        watchlist_changes=[WatchlistChange(ticker=t, action=a) for t, a in changes],
    )


async def test_watchlist_changes_run_before_trades(monkeypatch):
    fake = FakeServices(monkeypatch)
    resp = _response(trades=[("pypl", "buy", 5)], changes=[("pypl", "add"), ("TSLA", "remove")])
    actions = await service.execute_actions(resp, None, None)
    assert fake.calls == [("add", "pypl"), ("remove", "TSLA"), ("buy", "pypl", 5)]
    assert actions["watchlist_changes"] == [
        {"ticker": "PYPL", "action": "add", "status": "executed", "error": None},
        {"ticker": "TSLA", "action": "remove", "status": "executed", "error": None},
    ]
    assert actions["trades"] == [
        {
            "ticker": "PYPL",
            "side": "buy",
            "quantity": 5,
            "price": 100.0,
            "status": "executed",
            "error": None,
        }
    ]


async def test_partial_failure_keeps_going(monkeypatch):
    fake = FakeServices(
        monkeypatch,
        fail={
            "AAPL": TradeRejected("Insufficient cash"),
            "NOPE": NotOnWatchlist("NOPE is not on the watchlist"),
            "BOOM": RuntimeError("secret internals"),
        },
    )
    resp = _response(
        trades=[("AAPL", "buy", 1000), ("MSFT", "buy", 1), ("BOOM", "sell", 1)],
        changes=[("NOPE", "remove"), ("PYPL", "add")],
    )
    actions = await service.execute_actions(resp, None, None)
    assert len(fake.calls) == 5
    wl = actions["watchlist_changes"]
    assert wl[0] == {
        "ticker": "NOPE",
        "action": "remove",
        "status": "failed",
        "error": "NOPE is not on the watchlist",
    }
    assert wl[1]["status"] == "executed"
    trades = actions["trades"]
    assert trades[0] == {
        "ticker": "AAPL",
        "side": "buy",
        "quantity": 1000,
        "price": None,
        "status": "failed",
        "error": "Insufficient cash",
    }
    assert trades[1]["status"] == "executed" and trades[1]["price"] == 100.0
    assert trades[2]["status"] == "failed" and trades[2]["error"] == "Unexpected error"


async def test_handle_chat_stores_user_then_assistant(monkeypatch):
    fake = FakeServices(monkeypatch)
    monkeypatch.setenv("LLM_MOCK", "true")
    result = await service.handle_chat("buy please", None, None)
    assert [s[0] for s in fake.stored] == ["user", "assistant"]
    assert fake.stored[0] == ("user", "buy please", None)
    assert result["role"] == "assistant"
    assert result["content"] == "Buying 1 share of AAPL."
    assert result["actions"]["trades"][0]["status"] == "executed"


@pytest.mark.parametrize("exc", [LLMFailed("bad"), LLMTimeout("slow"), LLMUnavailable("nokey")])
async def test_llm_failure_executes_and_stores_nothing(monkeypatch, exc):
    fake = FakeServices(monkeypatch)
    monkeypatch.delenv("LLM_MOCK", raising=False)

    async def boom(messages):
        raise exc

    monkeypatch.setattr(service, "call_llm", boom)
    with pytest.raises(type(exc)):
        await service.handle_chat("buy", None, None)
    assert fake.calls == [] and fake.stored == []


async def test_real_path_builds_prompt_from_history(monkeypatch):
    FakeServices(monkeypatch)
    monkeypatch.delenv("LLM_MOCK", raising=False)
    monkeypatch.setattr(
        service,
        "get_chat_messages",
        lambda limit=None: [{"role": "user", "content": "earlier", "actions": None}],
    )
    seen = {}

    async def fake_llm(messages):
        seen["messages"] = messages
        return _response()

    monkeypatch.setattr(service, "call_llm", fake_llm)
    await service.handle_chat("now", None, None)
    contents = [m["content"] for m in seen["messages"]]
    assert contents[-2:] == ["earlier", "now"]
    assert "Cash:" in contents[1]


# --- router ---------------------------------------------------------------


@pytest.fixture
async def client():
    app = FastAPI()
    app.include_router(router)
    app.state.price_cache = None
    app.state.market_source = None
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as c:
        yield c


@pytest.mark.parametrize(
    "exc, status",
    [(LLMFailed("bad output"), 502), (LLMUnavailable("no key"), 503), (LLMTimeout("slow"), 504)],
)
async def test_post_chat_error_codes(monkeypatch, client, exc, status):
    FakeServices(monkeypatch)
    monkeypatch.delenv("LLM_MOCK", raising=False)

    async def boom(messages):
        raise exc

    monkeypatch.setattr(service, "call_llm", boom)
    resp = await client.post("/api/chat", json={"message": "hi"})
    assert resp.status_code == status
    assert resp.json() == {"detail": str(exc)}


async def test_no_api_key_gives_503(monkeypatch, client):
    FakeServices(monkeypatch)
    monkeypatch.delenv("LLM_MOCK", raising=False)
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    resp = await client.post("/api/chat", json={"message": "hi"})
    assert resp.status_code == 503
    assert isinstance(resp.json()["detail"], str)


@pytest.mark.parametrize("body", [{}, {"message": ""}, {"message": "   "}, {"msg": "x"}])
async def test_post_chat_rejects_bad_input(monkeypatch, client, body):
    FakeServices(monkeypatch)
    resp = await client.post("/api/chat", json=body)
    assert resp.status_code == 422


async def test_post_chat_mock_shape(monkeypatch, client):
    FakeServices(monkeypatch)
    monkeypatch.setenv("LLM_MOCK", "true")
    resp = await client.post("/api/chat", json={"message": "add something"})
    assert resp.status_code == 200
    body = resp.json()
    assert set(body) == {"role", "content", "actions", "created_at"}
    assert body["actions"] == {
        "watchlist_changes": [
            {"ticker": "PYPL", "action": "add", "status": "executed", "error": None}
        ],
        "trades": [],
    }
