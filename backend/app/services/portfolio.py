"""Portfolio valuation from the database and the live price cache (PLAN.md §8).

Per-position price fields are None while a ticker has no cached price. Totals value
such a position at its average cost, so total value does not dip while Massive's
first poll is pending (MARKET_DATA_SUMMARY.md §10); it adds nothing to unrealized P&L.
"""

from app.database import DEFAULT_CASH, get_cash, get_positions, reset_user
from app.market import MarketDataSource, PriceCache
from app.services.pricing import sync_priced_tickers


def _position_row(pos: dict, cache: PriceCache) -> dict:
    ticker, quantity, avg_cost = pos["ticker"], float(pos["quantity"]), float(pos["avg_cost"])
    raw = cache.get_price(ticker)
    row = {
        "ticker": ticker,
        "quantity": round(quantity, 4),
        "avg_cost": round(avg_cost, 4),
        "current_price": None,
        "market_value": None,
        "unrealized_pnl": None,
        "unrealized_pnl_percent": None,
    }
    if raw is not None:
        price = round(raw, 2)  # the price the user sees and trades at
        row["current_price"] = price
        row["market_value"] = round(quantity * price, 2)
        row["unrealized_pnl"] = round((price - avg_cost) * quantity, 2)
        row["unrealized_pnl_percent"] = (
            round((price - avg_cost) / avg_cost * 100, 2) if avg_cost else 0.0
        )
    return row


def _value_and_pnl(pos: dict, cache: PriceCache) -> tuple[float, float]:
    quantity, avg_cost = float(pos["quantity"]), float(pos["avg_cost"])
    raw = cache.get_price(pos["ticker"])
    if raw is None:
        return quantity * avg_cost, 0.0
    price = round(raw, 2)
    return quantity * price, (price - avg_cost) * quantity


def portfolio_view(cache: PriceCache) -> dict:
    """The GET /api/portfolio response."""
    cash = get_cash()
    positions = get_positions()
    value = cash
    pnl = 0.0
    for pos in positions:
        v, p = _value_and_pnl(pos, cache)
        value += v
        pnl += p
    return {
        "cash_balance": round(cash, 2),
        "total_value": round(value, 2),
        "unrealized_pnl": round(pnl, 2),
        "positions": [_position_row(pos, cache) for pos in positions],
    }


def total_value(cache: PriceCache) -> float:
    """Cash plus positions at their cached price (avg cost when unpriced), for snapshots."""
    return round(get_cash() + sum(_value_and_pnl(p, cache)[0] for p in get_positions()), 2)


async def reset_portfolio(cache: PriceCache, source: MarketDataSource) -> dict:
    """Restore the seeded state in one transaction, re-sync pricing, return the portfolio."""
    reset_user(initial_snapshot_value=DEFAULT_CASH)
    await sync_priced_tickers(source)
    return portfolio_view(cache)
