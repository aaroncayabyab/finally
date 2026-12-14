"""Drive an endless ASGI stream in-process.

httpx.ASGITransport buffers the whole response body, so it never returns for an SSE
stream. This calls the ASGI app directly, collects body chunks, and sends
http.disconnect once enough have arrived.
"""

import asyncio


async def read_stream(app, path: str, chunks_wanted: int, timeout: float = 5.0):
    """Return (status, headers, body chunks) after `chunks_wanted` non-empty chunks."""
    start: dict = {}
    chunks: list[str] = []
    enough = asyncio.Event()
    request_sent = False

    async def receive():
        nonlocal request_sent
        if not request_sent:
            request_sent = True
            return {"type": "http.request", "body": b"", "more_body": False}
        await enough.wait()
        return {"type": "http.disconnect"}

    async def send(message):
        if message["type"] == "http.response.start":
            start.update(message)
        elif message["type"] == "http.response.body" and message.get("body"):
            chunks.append(message["body"].decode())
            if len(chunks) >= chunks_wanted:
                enough.set()

    scope = {
        "type": "http",
        "asgi": {"version": "3.0", "spec_version": "2.3"},
        "http_version": "1.1",
        "method": "GET",
        "scheme": "http",
        "path": path,
        "raw_path": path.encode(),
        "root_path": "",
        "query_string": b"",
        "headers": [(b"host", b"test")],
        "server": ("test", 80),
        "client": ("127.0.0.1", 50000),
    }
    await asyncio.wait_for(app(scope, receive, send), timeout)
    headers = {k.decode(): v.decode() for k, v in start.get("headers", [])}
    return start.get("status"), headers, chunks
