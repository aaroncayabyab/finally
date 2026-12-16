#!/usr/bin/env bash
# scripts/start_mac.sh
# Start FinAlly in Docker on macOS or Linux. Safe to run repeatedly (PLAN.md §11).
#
# Usage: scripts/start_mac.sh [--build] [--no-open]
#   --build    rebuild the image even if it already exists
#   --no-open  do not open the browser
#
# The app is published on 127.0.0.1 only: it has no login, so anyone who can reach the
# port can trade and spend OpenAI credit. Your data lives in the finally-data Docker
# volume and survives stopping, removing and rebuilding the container.
set -euo pipefail

# Overridable names, so automated checks can run this script against throwaway
# finally-e2e-* resources. The defaults are PLAN.md's.
IMAGE="${FINALLY_IMAGE:-finally}"
CONTAINER="${FINALLY_CONTAINER:-finally}"
VOLUME="${FINALLY_VOLUME:-finally-data}"
PORT="${FINALLY_PORT:-8000}"
URL="http://localhost:${PORT}"
HEALTH_URL="http://127.0.0.1:${PORT}/api/health"
HEALTH_WAIT_SECONDS=60
REVISION_LABEL="org.opencontainers.image.revision"

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

usage() {
  echo "Usage: scripts/start_mac.sh [--build] [--no-open]"
  echo "  --build    rebuild the image even if it already exists"
  echo "  --no-open  do not open the browser"
}

BUILD=0
OPEN=1
for arg in "$@"; do
  case "$arg" in
    --build) BUILD=1 ;;
    --no-open) OPEN=0 ;;
    -h|--help) usage; exit 0 ;;
    *)
      echo "Unknown option: $arg" >&2
      usage >&2
      exit 2
      ;;
  esac
done

# --- prerequisites ---

if ! command -v docker >/dev/null 2>&1; then
  echo "Docker is not installed. Get it from https://docs.docker.com/get-docker/" >&2
  exit 1
fi
if ! docker info >/dev/null 2>&1; then
  echo "Docker is not running. Start Docker Desktop and try again." >&2
  exit 1
fi

# --- .env (PLAN.md §5): created once from the template, never overwritten or printed ---

if [ ! -f .env ]; then
  cp .env.example .env
  chmod 600 .env
  echo "Created .env from .env.example. Add your OPENAI_API_KEY to .env to enable AI chat."
fi

# --- image ---

HEAD_SHA="$(git rev-parse HEAD 2>/dev/null || true)"

if [ "$BUILD" -eq 1 ] || ! docker image inspect "$IMAGE" >/dev/null 2>&1; then
  echo "Building the ${IMAGE} image..."
  docker build --build-arg GIT_SHA="${HEAD_SHA:-unknown}" -t "$IMAGE" .
  # A rebuilt image needs a fresh container; the volume keeps the data.
  docker rm -f "$CONTAINER" >/dev/null 2>&1 || true
fi

# Warn, never rebuild on our own, when the image was built from another commit.
if [ -n "$HEAD_SHA" ]; then
  LABEL="$(docker image inspect -f "{{with .Config.Labels}}{{index . \"${REVISION_LABEL}\"}}{{end}}" "$IMAGE" 2>/dev/null || true)"
  case "$LABEL" in "<no value>"|unknown) LABEL="" ;; esac
  if [ "$LABEL" != "$HEAD_SHA" ]; then
    BUILT_FROM="${LABEL:0:7}"
    echo "Warning: the ${IMAGE} image was built from ${BUILT_FROM:-an unknown commit}, but this checkout is at ${HEAD_SHA:0:7}. Run scripts/start_mac.sh --build to rebuild." >&2
  fi
fi

# --- container ---

app_is_healthy() {
  if command -v curl >/dev/null 2>&1; then
    curl -fsS --max-time 2 "$HEALTH_URL" >/dev/null 2>&1
  else
    [ "$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{end}}' "$CONTAINER" 2>/dev/null)" = "healthy" ]
  fi
}

if [ -n "$(docker ps -q --filter "name=^${CONTAINER}$")" ]; then
  echo "FinAlly is already running."
else
  # A stopped container left over from an earlier run; the volume keeps the data.
  docker rm -f "$CONTAINER" >/dev/null 2>&1 || true
  docker run -d \
    --name "$CONTAINER" \
    --volume "${VOLUME}:/app/db" \
    --publish "127.0.0.1:${PORT}:8000" \
    --env-file .env \
    --stop-timeout 10 \
    "$IMAGE" >/dev/null

  printf "Starting FinAlly"
  healthy=0
  for _ in $(seq 1 "$HEALTH_WAIT_SECONDS"); do
    if app_is_healthy; then
      healthy=1
      break
    fi
    if [ -z "$(docker ps -q --filter "name=^${CONTAINER}$")" ]; then
      break  # the container exited: no point waiting
    fi
    printf "."
    sleep 1
  done
  echo
  if [ "$healthy" -ne 1 ]; then
    echo "FinAlly did not become healthy within ${HEALTH_WAIT_SECONDS} s. Last log lines:" >&2
    docker logs --tail 50 "$CONTAINER" >&2 || true
    exit 1
  fi
fi

echo "FinAlly is running at ${URL}"
echo "Stop it with scripts/stop_mac.sh. Your data stays in the '${VOLUME}' Docker volume."

if [ "$OPEN" -eq 1 ]; then
  if command -v open >/dev/null 2>&1; then
    open "$URL" >/dev/null 2>&1 || true
  elif command -v xdg-open >/dev/null 2>&1; then
    xdg-open "$URL" >/dev/null 2>&1 || true
  fi
fi
