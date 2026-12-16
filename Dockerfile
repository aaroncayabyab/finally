# Dockerfile
# FinAlly: one image, one port (PLAN.md §11). Stage 1 builds the static Next.js export;
# stage 2 runs FastAPI, which serves the API, the SSE stream and that export on port 8000.

# --- stage 1: frontend static export ---
FROM node:26-slim AS frontend
WORKDIR /frontend
ENV NEXT_TELEMETRY_DISABLED=1
# Dependencies first, so a source edit does not invalidate the npm ci layer
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
# output: "export" (frontend/next.config.ts) writes the static site to /frontend/out
RUN npm run build

# --- stage 2: Python runtime ---
FROM python:3.12-slim
COPY --from=ghcr.io/astral-sh/uv:0.13.15 /uv /uvx /bin/

# LITELLM_MODE=PRODUCTION stops `import litellm` from loading a .env file, and the local
# cost map stops a network fetch at import (plan 03-09). FINALLY_DB_PATH puts the database
# in the finally-data volume; FINALLY_STATIC_DIR points FastAPI at the export.
ENV UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_PYTHON_DOWNLOADS=never \
    PYTHONUNBUFFERED=1 \
    LITELLM_MODE=PRODUCTION \
    LITELLM_LOCAL_MODEL_COST_MAP=True \
    FINALLY_DB_PATH=/app/db/finally.db \
    FINALLY_STATIC_DIR=/app/static \
    PATH="/app/.venv/bin:$PATH"
WORKDIR /app

# Dependencies only, from the committed lock (cached until uv.lock or pyproject.toml change).
# --locked fails the build when pyproject.toml and uv.lock disagree, instead of re-resolving.
RUN --mount=type=cache,target=/root/.cache/uv \
    --mount=type=bind,source=backend/uv.lock,target=uv.lock \
    --mount=type=bind,source=backend/pyproject.toml,target=pyproject.toml \
    uv sync --locked --no-dev --no-install-project

# Application code, then the project itself (no dev group: rich, pytest and ruff stay out)
COPY backend/ /app/
RUN --mount=type=cache,target=/root/.cache/uv \
    uv sync --locked --no-dev

COPY --from=frontend /frontend/out /app/static

# The finally-data named volume mounts here (PLAN.md §11). No VOLUME instruction: a
# volume-less `docker run` (as the E2E suite does) would otherwise leave an anonymous
# volume behind on every run.
RUN mkdir -p /app/db

# Placed after the dependency layers, so a new commit rebuilds only this label.
# scripts/start_mac.sh compares it with the checkout to warn about a stale image.
ARG GIT_SHA=unknown
LABEL org.opencontainers.image.revision=$GIT_SHA \
      org.opencontainers.image.title=FinAlly

EXPOSE 8000

# The slim image has no curl, so the probe uses the Python standard library.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --start-interval=2s --retries=3 \
    CMD ["python", "-c", "import sys, urllib.request; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8000/api/health', timeout=4).status == 200 else 1)"]

# Single worker: the price cache and background tasks live in process memory (PLAN.md §6).
# Exec form keeps uvicorn as PID 1, so it receives docker stop's SIGTERM. Open SSE streams
# end on that signal (app.main.chain_shutdown_signals); the 5 s graceful timeout is the
# backstop for a slow in-flight request, inside the 10 s stop budget the scripts set.
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1", "--timeout-graceful-shutdown", "5"]
