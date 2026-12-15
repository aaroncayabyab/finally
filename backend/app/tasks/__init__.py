# backend/app/tasks/__init__.py
"""Background tasks run inside the app process by the lifespan."""

from .periodic import run_periodic

__all__ = ["run_periodic"]
