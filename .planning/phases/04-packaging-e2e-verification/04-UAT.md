---
status: testing
phase: 04-packaging-e2e-verification
source: [04-VERIFICATION.md]
started: 2026-12-16T16:53:22Z
updated: 2026-12-16T16:53:22Z
---

## Current Test

number: 1
name: Windows scripts on a real Windows host with Docker Desktop and Windows PowerShell 5.1
expected: |
  Run `powershell -ExecutionPolicy Bypass -File .\scripts\start_windows.ps1` twice, then `stop_windows.ps1` twice, then start again. .env is created, the image builds, http://localhost:8000 serves a working app, the second start prints 'already running', the first stop says the data is kept and the second says 'not running', `finally-data` is still listed, a trade made before the stop survives, and `docker port finally` shows 127.0.0.1:8000.
awaiting: user response

## Tests

### 1. Windows scripts on a real Windows host with Docker Desktop and Windows PowerShell 5.1
expected: Run `powershell -ExecutionPolicy Bypass -File .\scripts\start_windows.ps1` twice, then `stop_windows.ps1` twice, then start again. .env is created, the image builds, http://localhost:8000 serves a working app, the second start prints 'already running', the first stop says the data is kept and the second says 'not running', `finally-data` is still listed, a trade made before the stop survives, and `docker port finally` shows 127.0.0.1:8000.
result: [pending]

### 2. start_mac.sh --build, stop_mac.sh and docker compose against the user's own .env and finally-data account
expected: `scripts/start_mac.sh --build` builds with no staleness warning afterwards and starts. The existing account (earlier trades, VOO/VTI on the watchlist) is upgraded in place. One real chat message is answered by the live model. `scripts/stop_mac.sh`, then `docker compose up -d` shows the same account on 127.0.0.1:8000, then `docker compose down` leaves `finally-data` in place.
result: [pending]

### 3. Visual polish of the packaged app at 1440 px or wider
expected: Dark modern-fintech look, fading green and red price flashes, sparklines that fill in, a responsive main chart, heatmap and P&L chart updating after a trade, and a green connection dot.
result: [pending]

### 4. Re-run the Docker-backed suites once on the merged tree: `npm --prefix test test` and `npm --prefix test run test:packaging`
expected: 33 passed (30 e2e + 3 nokey) and 8 passed (packaging), no finally-e2e leftovers, finally-data intact.
result: [pending]

## Summary

total: 4
passed: 0
issues: 0
pending: 4
skipped: 0
blocked: 0

## Gaps
