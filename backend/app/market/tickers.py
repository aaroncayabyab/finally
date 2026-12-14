# backend/app/market/tickers.py
"""Ticker validation shared by every entry point."""

import re

_TICKER_RE = re.compile(r"[A-Z]{1,5}(\.[A-Z]{1,2})?")


class InvalidTickerError(ValueError):
    """Raised for a malformed ticker. The API layer maps it to HTTP 422."""


def normalize_ticker(raw: str) -> str:
    """Strip, uppercase and validate: 1-5 letters, optional class suffix (BRK.B)."""
    if not isinstance(raw, str):
        raise InvalidTickerError(f"Invalid ticker: {raw!r}")
    ticker = raw.strip().upper()
    if not _TICKER_RE.fullmatch(ticker):
        raise InvalidTickerError(f"Invalid ticker: {raw!r}")
    return ticker
