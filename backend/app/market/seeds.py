# backend/app/market/seeds.py
"""Seed prices and GBM parameters. Unknown tickers get parameters derived from their symbol."""

import hashlib
from dataclasses import dataclass


@dataclass(frozen=True, slots=True)
class TickerParams:
    seed_price: float
    sigma: float  # annual volatility, e.g. 0.25 = 25%
    mu: float = 0.05  # annual drift, e.g. 0.05 = +5% a year
    sector: str = "other"


SEED_PRICES: dict[str, TickerParams] = {
    "AAPL": TickerParams(190.00, 0.25, sector="tech"),
    "GOOGL": TickerParams(175.00, 0.28, sector="tech"),
    "MSFT": TickerParams(420.00, 0.22, sector="tech"),
    "AMZN": TickerParams(185.00, 0.30, sector="tech"),
    "NVDA": TickerParams(140.00, 0.50, sector="tech"),
    "META": TickerParams(580.00, 0.35, sector="tech"),
    "NFLX": TickerParams(110.00, 0.35, sector="tech"),
    "TSLA": TickerParams(250.00, 0.55, sector="auto"),
    "JPM": TickerParams(220.00, 0.20, sector="finance"),
    "V": TickerParams(290.00, 0.18, sector="finance"),
}

# Factor loadings per sector: (beta_market, beta_sector). beta_m² + beta_s² must be <= 1.
SECTORS: dict[str, tuple[float, float]] = {
    "tech": (0.5, 0.6),
    "finance": (0.5, 0.6),
    "auto": (0.5, 0.6),
    "other": (0.5, 0.0),
}

_MIN_PRICE, _MAX_PRICE = 10.0, 500.0
_MIN_SIGMA, _MAX_SIGMA = 0.20, 0.60


def _unit(digest: bytes, offset: int) -> float:
    """A float in [0, 1) from 8 bytes of a digest."""
    return int.from_bytes(digest[offset : offset + 8], "big") / 2**64


def params_for(ticker: str) -> TickerParams:
    """Known tickers use the table; any other ticker gets parameters derived from its symbol."""
    if ticker in SEED_PRICES:
        return SEED_PRICES[ticker]
    digest = hashlib.sha256(ticker.encode()).digest()
    # Log-uniform between $10 and $500, so cheap and expensive stocks are equally likely
    price = _MIN_PRICE * (_MAX_PRICE / _MIN_PRICE) ** _unit(digest, 0)
    sigma = _MIN_SIGMA + (_MAX_SIGMA - _MIN_SIGMA) * _unit(digest, 8)
    return TickerParams(seed_price=round(price, 2), sigma=round(sigma, 2))
