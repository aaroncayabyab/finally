# backend/tests/llm/test_schema.py
"""The structured-output schema meets OpenAI's strict rules, and parsing matches it (CHAT-02).

One Pydantic source of truth: response_format() embeds LLMReply.model_json_schema(), the
same class that parses the reply, so the two cannot drift apart.
"""

import json

import pytest
from pydantic import ValidationError

import app.llm as llm
from app.llm import LLMReply

# Keywords OpenAI's strict mode does not support (structured-outputs guide).
FORBIDDEN = {
    "default",
    "allOf",
    "not",
    "if",
    "then",
    "else",
    "dependentRequired",
    "dependentSchemas",
}

VALID = {"message": "ok", "trades": [], "watchlist_changes": []}


def _walk(node):
    """Every dict in the schema, depth first, $defs included."""
    if isinstance(node, dict):
        yield node
        for value in node.values():
            yield from _walk(value)
    elif isinstance(node, list):
        for value in node:
            yield from _walk(value)


def test_reply_schema_meets_openai_strict_rules():
    fmt = llm.response_format()
    assert fmt["type"] == "json_schema"
    assert fmt["json_schema"]["strict"] is True
    schema = fmt["json_schema"]["schema"]
    assert schema["type"] == "object"
    assert "anyOf" not in schema
    objects = 0
    for node in _walk(schema):
        assert not FORBIDDEN & node.keys(), node
        if node.get("type") == "object":
            objects += 1
            assert node["additionalProperties"] is False
            assert set(node["required"]) == set(node["properties"])
    assert objects == 3  # the reply, a trade and a watchlist change


def test_response_format_is_named_and_built_from_llm_reply():
    fmt = llm.response_format()
    assert set(fmt) == {"type", "json_schema"}
    assert set(fmt["json_schema"]) == {"name", "strict", "schema"}
    assert fmt["json_schema"]["name"] == "finally_reply"
    assert fmt["json_schema"]["schema"] == LLMReply.model_json_schema()


def test_response_format_has_no_item_limits():
    """The caps are told to the model, never encoded, so it is never silently cut."""
    text = json.dumps(llm.response_format())
    assert "maxItems" not in text
    assert "minItems" not in text


def test_response_format_returns_a_fresh_dict():
    first = llm.response_format()
    first["json_schema"]["schema"]["type"] = "array"
    assert llm.response_format()["json_schema"]["schema"]["type"] == "object"


# --- parsing (edge CHAT-02 empty, ordering) ---


def test_a_message_with_two_empty_lists_is_valid():
    reply = LLMReply.model_validate_json(json.dumps(VALID))
    assert reply == LLMReply(message="ok", trades=[], watchlist_changes=[])


@pytest.mark.parametrize("missing", ["message", "trades", "watchlist_changes"])
def test_a_missing_key_is_rejected(missing):
    data = {k: v for k, v in VALID.items() if k != missing}
    with pytest.raises(ValidationError):
        LLMReply.model_validate_json(json.dumps(data))


@pytest.mark.parametrize(
    "data",
    [
        dict(VALID, extra=1),
        dict(VALID, trades=[{"ticker": "AAPL", "side": "buy", "quantity": 1, "price": 1}]),
        dict(VALID, watchlist_changes=[{"ticker": "AAPL", "action": "add", "why": "x"}]),
    ],
    ids=["root", "trade", "watchlist-change"],
)
def test_an_extra_key_is_rejected(data):
    with pytest.raises(ValidationError):
        LLMReply.model_validate_json(json.dumps(data))


def test_parsed_actions_keep_the_model_order():
    data = dict(
        VALID,
        trades=[
            {"ticker": "NVDA", "side": "buy", "quantity": 3},
            {"ticker": "AAPL", "side": "sell", "quantity": 1},
            {"ticker": "MSFT", "side": "buy", "quantity": 0.5},
        ],
        watchlist_changes=[
            {"ticker": "PYPL", "action": "add"},
            {"ticker": "SHOP", "action": "remove"},
        ],
    )
    reply = LLMReply.model_validate_json(json.dumps(data))
    assert [(t.ticker, t.side, t.quantity) for t in reply.trades] == [
        ("NVDA", "buy", 3.0),
        ("AAPL", "sell", 1.0),
        ("MSFT", "buy", 0.5),
    ]
    assert [(c.ticker, c.action) for c in reply.watchlist_changes] == [
        ("PYPL", "add"),
        ("SHOP", "remove"),
    ]
