# backend/app/api/headers.py
"""Anti-framing, nosniff and referrer headers on every response (ASVS V14.4, PLAN.md §11)."""

from starlette.datastructures import MutableHeaders
from starlette.types import ASGIApp, Message, Receive, Scope, Send

# The app has no login, so a foreign page that framed it could trick a click on Buy or
# Reset. The static frontend cannot set frame-ancestors from a <meta> tag (browsers ignore
# it there), so the backend sends both the CSP directive and the older X-Frame-Options.
SECURITY_HEADERS: tuple[tuple[str, str], ...] = (
    ("X-Frame-Options", "DENY"),
    ("Content-Security-Policy", "frame-ancestors 'none'"),
    ("X-Content-Type-Options", "nosniff"),
    ("Referrer-Policy", "no-referrer"),
)


class SecurityHeadersMiddleware:
    """Add SECURITY_HEADERS to every HTTP response that does not already set them.

    A plain ASGI callable on purpose: it touches only the http.response.start message and
    passes body messages through unchanged, so the endless SSE price stream is never
    buffered. Starlette's body-wrapping base middleware class would interfere with it.
    """

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        async def send_with_headers(message: Message) -> None:
            if message["type"] == "http.response.start":
                message.setdefault("headers", [])  # optional in the ASGI spec
                headers = MutableHeaders(scope=message)
                for name, value in SECURITY_HEADERS:
                    headers.setdefault(name, value)
            await send(message)

        await self.app(scope, receive, send_with_headers)
