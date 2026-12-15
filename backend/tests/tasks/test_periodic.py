# backend/tests/tasks/test_periodic.py
"""run_periodic: calls on an interval, survives errors, stops on cancellation."""

import asyncio
import importlib
import logging

import pytest


def periodic():
    """The module under test, resolved inside each test body."""
    return importlib.import_module("app.tasks.periodic")


class Counter:
    """An async callable that counts calls and can fail on chosen calls."""

    def __init__(self, fail_on: dict[int, BaseException] | None = None):
        self.calls = 0
        self.fail_on = fail_on or {}

    async def __call__(self) -> None:
        self.calls += 1
        if self.calls in self.fail_on:
            raise self.fail_on[self.calls]


async def wait_for_calls(counter: Counter, count: int, timeout: float = 2.0) -> None:
    async def poll() -> None:
        while counter.calls < count:
            await asyncio.sleep(0.005)

    await asyncio.wait_for(poll(), timeout)


async def stop(task: asyncio.Task) -> None:
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task


async def test_run_immediately_calls_once_before_the_first_interval():
    counter = Counter()
    task = asyncio.create_task(periodic().run_periodic(counter, 10, run_immediately=True))
    await asyncio.sleep(0.05)
    assert counter.calls == 1
    await stop(task)


async def test_waits_one_interval_first_unless_run_immediately():
    counter = Counter()
    task = asyncio.create_task(periodic().run_periodic(counter, 0.05, run_immediately=False))
    await asyncio.sleep(0.02)
    assert counter.calls == 0
    await asyncio.sleep(0.15)
    assert counter.calls >= 2
    await stop(task)


async def test_an_error_is_logged_and_the_loop_keeps_going(caplog):
    counter = Counter(fail_on={1: RuntimeError("boom")})
    with caplog.at_level(logging.ERROR, logger="app.tasks.periodic"):
        task = asyncio.create_task(periodic().run_periodic(counter, 0.01, run_immediately=True))
        await wait_for_calls(counter, 3)
        await stop(task)

    errors = [
        r for r in caplog.records if r.name == "app.tasks.periodic" and r.levelno == logging.ERROR
    ]
    assert len(errors) == 1
    assert "Periodic task" in errors[0].getMessage()
    assert errors[0].exc_info is not None
    assert isinstance(errors[0].exc_info[1], RuntimeError)


async def test_cancelling_stops_the_loop():
    counter = Counter()
    task = asyncio.create_task(periodic().run_periodic(counter, 0.01, run_immediately=True))
    await wait_for_calls(counter, 2)
    await stop(task)
    assert task.cancelled()
    calls = counter.calls
    await asyncio.sleep(0.05)
    assert counter.calls == calls


async def test_cancelled_error_from_the_function_stops_the_loop():
    counter = Counter(fail_on={1: asyncio.CancelledError()})
    task = asyncio.create_task(periodic().run_periodic(counter, 0.01, run_immediately=True))
    with pytest.raises(asyncio.CancelledError):
        await task
    assert task.cancelled()
    assert counter.calls == 1


def test_package_exports_run_periodic():
    tasks = importlib.import_module("app.tasks")
    assert tasks.__all__ == ["run_periodic"]
    assert tasks.run_periodic is periodic().run_periodic
