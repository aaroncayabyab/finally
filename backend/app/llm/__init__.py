# backend/app/llm/__init__.py
"""The chat model seam: prompt, structured reply schema, the mock, LiteLLM and unavailable
clients, and the factory.

Imports nothing from app.services or app.api, so the services can depend on it freely.
Importing this package never imports litellm: LiteLLMClient loads it only when constructed.
"""

from .client import LLMClient, UnavailableLLMClient, create_llm_client
from .litellm_client import LiteLLMClient
from .mock import MockLLMClient
from .prompt import SYSTEM_PROMPT, build_messages
from .schema import LLMReply, LLMTrade, LLMWatchlistChange, response_format

__all__ = [
    "SYSTEM_PROMPT",
    "LLMClient",
    "LLMReply",
    "LLMTrade",
    "LLMWatchlistChange",
    "LiteLLMClient",
    "MockLLMClient",
    "UnavailableLLMClient",
    "build_messages",
    "create_llm_client",
    "response_format",
]
