#!/usr/bin/env bash
# scripts/stop_mac.sh
# Stop and remove the FinAlly container on macOS or Linux. Safe to run repeatedly
# (PLAN.md §11). The finally-data volume is kept, so your portfolio persists.
#
# Usage: scripts/stop_mac.sh
set -euo pipefail

# Same overrides as start_mac.sh; the defaults are PLAN.md's names.
CONTAINER="${FINALLY_CONTAINER:-finally}"
VOLUME="${FINALLY_VOLUME:-finally-data}"

for arg in "$@"; do
  case "$arg" in
    -h|--help) echo "Usage: scripts/stop_mac.sh"; exit 0 ;;
    *) echo "Unknown option: $arg" >&2; echo "Usage: scripts/stop_mac.sh" >&2; exit 2 ;;
  esac
done

if ! command -v docker >/dev/null 2>&1; then
  echo "Docker is not installed." >&2
  exit 1
fi
if ! docker info >/dev/null 2>&1; then
  echo "Docker is not running. Start Docker Desktop and try again." >&2
  exit 1
fi

if docker container inspect "$CONTAINER" >/dev/null 2>&1; then
  # 10 s lets uvicorn finish its graceful shutdown (5 s backstop) before Docker kills it.
  docker stop -t 10 "$CONTAINER" >/dev/null
  docker rm "$CONTAINER" >/dev/null
  echo "FinAlly stopped. Your data is kept in the '${VOLUME}' Docker volume."
else
  echo "FinAlly is not running."
fi
