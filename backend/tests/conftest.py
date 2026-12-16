import pytest

import app.database as database


@pytest.fixture(autouse=True)
def isolate_db(tmp_path, monkeypatch):
    """No test can reach the developer's db/finally.db, even one that forgets db_path."""
    monkeypatch.setattr(database, "DB_PATH", tmp_path / "finally.db")


@pytest.fixture(autouse=True)
def mock_llm(monkeypatch):
    """No test can reach a real model or read a developer's key: chat runs on the mock."""
    monkeypatch.setenv("LLM_MOCK", "true")
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)


@pytest.fixture
def db_path(tmp_path, monkeypatch):
    """A fresh, initialized database used by every database function in the test."""
    path = tmp_path / "finally.db"
    monkeypatch.setattr(database, "DB_PATH", path)
    database.init_db()
    return path
