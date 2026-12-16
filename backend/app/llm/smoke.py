# backend/app/llm/smoke.py
"""Opt-in real-model smoke run: one chat turn and one forced timeout against gpt-6-luna.

This bills a few cents on the OpenAI account behind OPENAI_API_KEY, so it never runs on its
own: not in the test suite, not at startup. A human runs it by hand, from backend/:

    set -a && . ../.env && set +a && FINALLY_LIVE_LLM=1 .venv/bin/python -m app.llm.smoke

It sends "What's in my portfolio?" with a $10,000 cash, no-positions context through
LiteLLMClient and prints the latency, finish_reason, token usage and the parsed reply. Then
it makes one call with timeout=0.5 and prints the exception raised and its cause. It never
prints the key. Exit codes: 0 when the turn parsed and the short call raised LLMTimeout,
1 otherwise, 2 when not enabled (FINALLY_LIVE_LLM is not "1" or the key is blank).
"""

import asyncio
import os
import time
from typing import Any

from app.errors import LLMTimeout
from app.llm.litellm_client import MODEL, LiteLLMClient
from app.llm.prompt import build_messages

__all__ = ["main"]

QUESTION = "What's in my portfolio?"
SHORT_TIMEOUT = 0.5

# A fresh account: $10,000 cash, no positions, two watched tickers with prices.
CONTEXT: dict[str, Any] = {
    "portfolio": {
        "cash_balance": 10000.0,
        "total_value": 10000.0,
        "unrealized_pnl": 0.0,
        "positions": [],
    },
    "watchlist": [
        {"ticker": "AAPL", "price": 190.0, "previous_price": 189.9, "reference_price": 190.0},
        {"ticker": "NVDA", "price": 800.0, "previous_price": 801.2, "reference_price": 795.0},
    ],
}


class _Recorder:
    """Wraps litellm.acompletion to keep the finish_reason and usage the client discards."""

    def __init__(self) -> None:
        self.finish_reason: object = None
        self.usage: object = None

    async def __call__(self, **kwargs: Any) -> Any:
        import litellm  # LiteLLMClient has already imported it with the safe defaults

        response = await litellm.acompletion(**kwargs)
        choices = getattr(response, "choices", None) or [None]
        self.finish_reason = getattr(choices[0], "finish_reason", None)
        self.usage = getattr(response, "usage", None)
        return response


def _usage_text(usage: object) -> str:
    if usage is None:
        return "unknown"
    fields = ("prompt_tokens", "completion_tokens", "total_tokens")
    return ", ".join(f"{name}={getattr(usage, name, '?')}" for name in fields)


async def _run(api_key: str) -> int:
    messages = build_messages(CONTEXT, [], QUESTION)
    recorder = _Recorder()
    ok = True

    print(f"1) One turn through LiteLLMClient ({MODEL}): {QUESTION!r}")
    client = LiteLLMClient(api_key, completion=recorder)
    start = time.monotonic()
    try:
        reply = await client.complete(messages)
    except Exception as exc:  # report and carry on to the timeout check
        ok = False
        cause = type(exc.__cause__).__name__ if exc.__cause__ else "none"
        print(f"   FAILED: {type(exc).__name__} (cause: {cause})")
    else:
        print(f"   message: {reply.message}")
        print(f"   trades: {len(reply.trades)}, watchlist_changes: {len(reply.watchlist_changes)}")
    print(f"   latency: {time.monotonic() - start:.2f} s")
    print(f"   finish_reason: {recorder.finish_reason}")
    print(f"   usage: {_usage_text(recorder.usage)}")

    print(f"2) One call with timeout={SHORT_TIMEOUT}")
    short = LiteLLMClient(api_key, completion=recorder, timeout=SHORT_TIMEOUT)
    start = time.monotonic()
    try:
        await short.complete(messages)
    except Exception as exc:
        cause = type(exc.__cause__).__name__ if exc.__cause__ else "none"
        print(f"   raised: {type(exc).__name__} (cause: {cause})")
        ok = ok and isinstance(exc, LLMTimeout)
    else:
        ok = False
        print("   no exception: the short timeout did not fire")
    print(f"   after: {time.monotonic() - start:.2f} s")

    print("SMOKE OK" if ok else "SMOKE FAILED")
    return 0 if ok else 1


def main() -> int:
    """Run the smoke check when enabled; see the module docstring for the exit codes."""
    api_key = os.environ.get("OPENAI_API_KEY", "").strip()
    if os.environ.get("FINALLY_LIVE_LLM") != "1" or not api_key:
        print(
            "Real-model smoke run not enabled: it bills a real OpenAI call. Set "
            "FINALLY_LIVE_LLM=1 and OPENAI_API_KEY to run it."
        )
        return 2
    return asyncio.run(_run(api_key))


if __name__ == "__main__":
    raise SystemExit(main())
