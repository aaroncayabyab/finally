# backend/app/tasks/periodic.py
"""Background loops owned by the app lifespan (PLAN.md §7: in-app tasks, not cron)."""

import asyncio
import logging
from collections.abc import Awaitable, Callable

log = logging.getLogger(__name__)


async def run_periodic(
    fn: Callable[[], Awaitable[object]], interval: float, *, run_immediately: bool
) -> None:
    """Call fn every interval seconds until cancelled.

    Waits one interval before the first call unless run_immediately is true. An
    ordinary exception from one call is logged and the loop sleeps a full interval
    before trying again, so the task never dies silently and never spins.
    Cancellation, from outside or raised by fn itself, stops the loop.
    """
    if not run_immediately:
        await asyncio.sleep(interval)
    while True:
        try:
            await fn()
        except asyncio.CancelledError:
            raise
        except Exception:
            log.exception("Periodic task %s failed", getattr(fn, "__qualname__", fn))
        await asyncio.sleep(interval)
