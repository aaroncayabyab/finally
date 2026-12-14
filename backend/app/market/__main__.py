# backend/app/market/__main__.py
"""Watch the active market data source: `uv run python -m app.market [seconds]`."""

import asyncio
import logging
import sys

from . import PriceCache, create_market_data_source

TICKERS = ["AAPL", "MSFT", "NVDA", "JPM", "PYPL"]


async def main(seconds: float) -> None:
    cache = PriceCache()
    source = create_market_data_source(cache)
    await source.start(TICKERS)
    try:
        for _ in range(int(seconds / 0.5)):
            await asyncio.sleep(0.5)
            row = "  ".join(
                f"{u.ticker:<5}{u.price:>9.2f} {u.change_percent:+.2f}% {u.direction:<4}"
                for _, u in sorted(cache.get_all().items())
            )
            print(row or "waiting for first prices...")
    finally:
        await source.stop()


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    asyncio.run(main(float(sys.argv[1]) if len(sys.argv) > 1 else 5.0))
