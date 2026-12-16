# backend/tests/test_shutdown.py
"""Clean, fast shutdown with SSE clients connected (STATE.md Phase 4 blocker).

On SIGTERM uvicorn waits for every open response before lifespan shutdown, and an SSE
stream never ends by itself, so `docker stop` used to fall through to SIGKILL. The app
chains its own handler in front of uvicorn's: it sets `app.state.shutting_down`, and the
stream route ends its generator when that flag is set. These tests cover the flag at the
unit, route, lifespan, process and (via the plan's container check) image levels.
"""

import asyncio
import os
import signal
import socket
import subprocess
import sys
import threading
import time
from pathlib import Path

import httpx
import pytest

import app.main as main_module
from app.main import app, lifespan
from app.market import PriceCache
from app.market.stream import price_events
from tests.asgi import read_stream

BACKEND_DIR = Path(__file__).resolve().parents[1]
RETRY_LINE = "retry: 2000\n\n"


@pytest.fixture
async def running_app(db_path, monkeypatch):
    monkeypatch.delenv("MASSIVE_API_KEY", raising=False)
    async with lifespan(app):
        yield app


@pytest.fixture
def restore_sigterm_and_sigint():
    """Put back whatever SIGTERM and SIGINT handlers a test changes."""
    saved = {sig: signal.getsignal(sig) for sig in (signal.SIGTERM, signal.SIGINT)}
    try:
        yield
    finally:
        for sig, handler in saved.items():
            signal.signal(sig, handler)


def _child_env(tmp_path: Path) -> dict[str, str]:
    """The developer's environment minus any key, so a child can never reach a real service."""
    env = dict(os.environ)
    for name in ("OPENAI_API_KEY", "MASSIVE_API_KEY"):
        env.pop(name, None)
    env.update(
        FINALLY_DB_PATH=str(tmp_path / "finally.db"),
        FINALLY_STATIC_DIR=str(tmp_path / "static"),  # no index.html: API only
        LLM_MOCK="true",
        LITELLM_MODE="PRODUCTION",
        LITELLM_LOCAL_MODEL_COST_MAP="True",
    )
    return env


# --- the stream route ---


async def test_stream_route_ends_on_its_own_when_shutdown_has_begun(running_app):
    running_app.state.shutting_down.set()
    # chunks_wanted=5 would take about 1.5 s of simulator ticks; the client never
    # disconnects first, so only the flag can end the response this early.
    status, _, chunks = await read_stream(
        running_app, "/api/stream/prices", chunks_wanted=5, timeout=2.0
    )
    assert status == 200
    assert chunks == [RETRY_LINE]


async def test_stream_route_ends_mid_stream_while_the_client_is_still_connected(running_app):
    async def begin_shutdown_soon() -> None:
        await asyncio.sleep(0.3)
        running_app.state.shutting_down.set()

    trigger = asyncio.create_task(begin_shutdown_soon())
    started = time.monotonic()
    # 100 chunks would take about 50 s; the client stays connected throughout.
    status, _, chunks = await read_stream(
        running_app, "/api/stream/prices", chunks_wanted=100, timeout=5.0
    )
    await trigger
    assert status == 200
    assert time.monotonic() - started < 2.0
    assert chunks[0] == RETRY_LINE
    assert 2 <= len(chunks) < 100  # the initial state arrived before the flag was set


async def test_price_events_ends_when_the_stop_check_turns_true_mid_stream():
    cache = PriceCache()
    cache.update("AAPL", 190.0, 190.0)
    flag = threading.Event()
    checks = 0

    async def should_stop() -> bool:
        nonlocal checks
        checks += 1
        if checks == 3:
            flag.set()  # a signal arrives while the stream is running
        return flag.is_set()

    events = [e async for e in price_events(cache, should_stop, poll_interval=0)]
    assert events[0] == RETRY_LINE
    assert len(events) == 2  # retry + the initial state; the loop stopped at the flag
    assert checks == 3


# --- chain_shutdown_signals ---


@pytest.mark.parametrize("sig", [signal.SIGTERM, signal.SIGINT])
def test_chained_handler_sets_the_flag_then_runs_the_previous_one(sig, restore_sigterm_and_sigint):
    calls: list[int] = []

    def previous(signum, frame):
        calls.append(signum)

    signal.signal(sig, previous)
    flag = threading.Event()
    restore = main_module.chain_shutdown_signals(flag)
    installed = signal.getsignal(sig)
    assert installed is not previous

    installed(sig, None)
    assert flag.is_set()
    assert calls == [sig]

    restore()
    assert signal.getsignal(sig) is previous


def test_an_ignored_signal_only_sets_the_flag(restore_sigterm_and_sigint):
    signal.signal(signal.SIGTERM, signal.SIG_IGN)
    flag = threading.Event()
    restore = main_module.chain_shutdown_signals(flag)

    signal.getsignal(signal.SIGTERM)(signal.SIGTERM, None)  # returns: nothing else runs
    assert flag.is_set()

    restore()
    assert signal.getsignal(signal.SIGTERM) is signal.SIG_IGN


def test_a_handler_not_installed_from_python_only_sets_the_flag(
    restore_sigterm_and_sigint, monkeypatch
):
    real_getsignal = signal.getsignal
    monkeypatch.setattr(signal, "getsignal", lambda sig: None)  # what Python reports then
    flag = threading.Event()
    restore = main_module.chain_shutdown_signals(flag)
    installed = real_getsignal(signal.SIGTERM)

    installed(signal.SIGTERM, None)
    assert flag.is_set()

    restore()  # a previous handler Python cannot reinstall falls back to the default action
    assert real_getsignal(signal.SIGTERM) is signal.SIG_DFL


def test_off_the_main_thread_nothing_is_installed(restore_sigterm_and_sigint):
    before = signal.getsignal(signal.SIGTERM)
    seen: dict[str, object] = {}

    def worker() -> None:
        restore = main_module.chain_shutdown_signals(threading.Event())
        seen["handler"] = signal.getsignal(signal.SIGTERM)
        seen["restore_result"] = restore()
        seen["restore_callable"] = callable(restore)

    thread = threading.Thread(target=worker)
    thread.start()
    thread.join(5)

    assert seen == {"handler": before, "restore_result": None, "restore_callable": True}
    assert signal.getsignal(signal.SIGTERM) is before


def test_outside_uvicorn_sigterm_still_ends_the_process(tmp_path):
    code = (
        "import signal, threading\n"
        "from app.main import chain_shutdown_signals\n"
        "signal.signal(signal.SIGTERM, signal.SIG_DFL)\n"
        "chain_shutdown_signals(threading.Event())\n"
        "signal.raise_signal(signal.SIGTERM)\n"
        "print('survived SIGTERM')\n"
    )
    result = subprocess.run(
        [sys.executable, "-c", code],
        cwd=BACKEND_DIR,
        env=_child_env(tmp_path),
        capture_output=True,
        text=True,
        timeout=60,
    )
    assert result.returncode == -signal.SIGTERM, result.stdout + result.stderr
    assert "survived" not in result.stdout


# --- lifespan ---


async def test_lifespan_chains_the_handlers_and_restores_them(db_path, monkeypatch):
    monkeypatch.delenv("MASSIVE_API_KEY", raising=False)
    before = signal.getsignal(signal.SIGTERM)
    async with lifespan(app):
        flag = app.state.shutting_down
        assert isinstance(flag, threading.Event)
        assert not flag.is_set()
        assert signal.getsignal(signal.SIGTERM) is not before
    assert signal.getsignal(signal.SIGTERM) is before


# --- a real uvicorn process ---


def _free_port() -> int:
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
            probe.bind(("127.0.0.1", 0))
            return probe.getsockname()[1]
    except PermissionError as exc:
        pytest.skip(f"binding a local TCP socket is not permitted here (agent sandbox): {exc}")


def _wait_for_health(port: int, proc: subprocess.Popen, timeout: float = 30.0) -> None:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        assert proc.poll() is None, "uvicorn exited during startup"
        try:
            if httpx.get(f"http://127.0.0.1:{port}/api/health", timeout=1.0).status_code == 200:
                return
        except httpx.HTTPError:
            pass
        time.sleep(0.1)
    pytest.fail("uvicorn did not answer /api/health in time")


def _open_price_stream(port: int) -> socket.socket:
    """A raw client that stays connected after the first `data:` event arrives."""
    client = socket.create_connection(("127.0.0.1", port), timeout=10)
    client.sendall(b"GET /api/stream/prices HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n")
    received = b""
    while b"data: " not in received:
        chunk = client.recv(65536)
        assert chunk, "the stream closed before its first event"
        received += chunk
    return client


def test_sigterm_ends_uvicorn_quickly_with_an_sse_client_connected(tmp_path):
    port = _free_port()
    log_path = tmp_path / "uvicorn.log"
    with log_path.open("w") as log:
        proc = subprocess.Popen(
            [
                sys.executable,
                "-m",
                "uvicorn",
                "app.main:app",
                "--host",
                "127.0.0.1",
                "--port",
                str(port),
                "--workers",
                "1",
                "--timeout-graceful-shutdown",
                "5",
            ],
            cwd=BACKEND_DIR,
            env=_child_env(tmp_path),
            stdout=log,
            stderr=subprocess.STDOUT,
        )
        client = None
        try:
            _wait_for_health(port, proc)
            client = _open_price_stream(port)
            started = time.monotonic()
            proc.send_signal(signal.SIGTERM)
            returncode = proc.wait(timeout=10)
            elapsed = time.monotonic() - started
        finally:
            if client is not None:
                client.close()
            if proc.poll() is None:
                proc.kill()
                proc.wait()

    output = log_path.read_text()
    assert elapsed <= 3.0, output
    assert returncode in (0, -signal.SIGTERM), output
    assert "Application shutdown complete" in output
    assert "timeout graceful shutdown exceeded" not in output
