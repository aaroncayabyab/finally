import os

# Set before anything can import litellm (RESEARCH Pitfalls 5 and 7): PRODUCTION mode stops
# `import litellm` from loading the repo .env (which holds a real OPENAI_API_KEY) into this
# process, and the local cost map stops a remote fetch at import.
os.environ.setdefault("LITELLM_MODE", "PRODUCTION")
os.environ.setdefault("LITELLM_LOCAL_MODEL_COST_MAP", "True")

import pytest  # noqa: E402

import app.database as database  # noqa: E402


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
