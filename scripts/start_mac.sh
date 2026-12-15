#!/usr/bin/env bash
# Start FinAlly in Docker (macOS/Linux). Safe to run repeatedly.
#
# Usage: scripts/start_mac.sh [--build] [--no-open]
#   --build    rebuild the image even if it already exists
#   --no-open  don't open the browser
set -euo pipefail

IMAGE="finally"
CONTAINER="finally"
VOLUME="finally-data"
PORT="8000"
URL="http://localhost:${PORT}"

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

BUILD=0
OPEN=1
for arg in "$@"; do
  case "$arg" in
    --build) BUILD=1 ;;
    --no-open) OPEN=0 ;;
    -h|--help) sed -n '2,7p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "Unknown option: $arg (try --help)" >&2; exit 1 ;;
  esac
done

if ! command -v docker >/dev/null 2>&1; then
  echo "Docker is not installed. Get it from https://docs.docker.com/get-docker/" >&2
  exit 1
fi
if ! docker info >/dev/null 2>&1; then
  echo "Docker is not running. Start Docker Desktop and try again." >&2
  exit 1
fi

if [ ! -f .env ]; then
  cp .env.example .env
  echo "Created .env from .env.example. Add your OPENAI_API_KEY to .env to enable AI chat."
fi

if [ "$BUILD" -eq 1 ] || ! docker image inspect "$IMAGE" >/dev/null 2>&1; then
  echo "Building the $IMAGE image..."
  docker build -t "$IMAGE" .
  # A rebuilt image needs a fresh container
  docker rm -f "$CONTAINER" >/dev/null 2>&1 || true
fi

if [ "$(docker ps -q -f "name=^${CONTAINER}$")" ]; then
  echo "FinAlly is already running."
else
  # Remove a stopped container left over from an earlier run (the volume keeps the data)
  docker rm -f "$CONTAINER" >/dev/null 2>&1 || true
  docker run -d \
    --name "$CONTAINER" \
    -v "${VOLUME}:/app/db" \
    -p "127.0.0.1:${PORT}:8000" \
    --env-file .env \
    "$IMAGE" >/dev/null
  echo -n "Starting FinAlly"
  for _ in $(seq 1 30); do
    if curl -fs "${URL}/api/health" >/dev/null 2>&1; then break; fi
    echo -n "."
    sleep 1
  done
  echo
fi

echo "FinAlly is running at ${URL}"
echo "Stop it with scripts/stop_mac.sh (your data is kept in the '${VOLUME}' volume)."

if [ "$OPEN" -eq 1 ]; then
  if command -v open >/dev/null 2>&1; then
    open "$URL" >/dev/null 2>&1 || true
  elif command -v xdg-open >/dev/null 2>&1; then
    xdg-open "$URL" >/dev/null 2>&1 || true
  fi
fi
