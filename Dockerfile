# syntax=docker/dockerfile:1
# FinAlly: one image, one port. Stage 1 builds the static Next.js export,
# stage 2 runs FastAPI (which serves the API, the SSE stream and that export).

# ---------- Stage 1: frontend static export ----------
FROM node:26-slim AS frontend
WORKDIR /frontend
# Dependencies first, so source edits don't bust the npm cache layer
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build
# -> /frontend/out

# ---------- Stage 2: Python runtime ----------
FROM python:3.12-slim AS runtime

COPY --from=ghcr.io/astral-sh/uv:latest /uv /uvx /bin/

ENV UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_PYTHON_DOWNLOADS=never \
    PYTHONUNBUFFERED=1 \
    PATH="/app/.venv/bin:$PATH"

WORKDIR /app

# Dependencies first (cached unless pyproject.toml / uv.lock change)
COPY backend/pyproject.toml backend/uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project

# Application code, then install the project itself
COPY backend/ ./
RUN uv sync --frozen --no-dev

# Static frontend, served by FastAPI from /app/static
COPY --from=frontend /frontend/out ./static

# Database directory; the finally-data volume mounts here (PLAN.md §11)
RUN mkdir -p /app/db

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
    CMD ["python", "-c", "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8000/api/health', timeout=4).status == 200 else 1)"]

# Single worker: the price cache and background tasks live in process memory
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1"]
