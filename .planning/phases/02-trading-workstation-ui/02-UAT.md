---
status: testing
phase: 02-trading-workstation-ui
source: [02-VERIFICATION.md]
started: 2026-12-15T22:23:37Z
updated: 2026-12-15T22:23:37Z
---

## Current Test

number: 1
name: Open http://localhost:8000 (backend serving frontend/out) in a real browser and watch the default 10-ticker watchlist for 30 s
expected: |
  Prices stream; cells flash green or red only when the displayed price changes, never on first paint; sparklines fill in; daily change chips show signed values; one ticker is selected by default and clicking another swaps the main chart (no flash on the switch), showing 'warming up' while sparse
awaiting: user response

## Tests

### 1. Open http://localhost:8000 (backend serving frontend/out) in a real browser and watch the default 10-ticker watchlist for 30 s
expected: Prices stream; cells flash green or red only when the displayed price changes, never on first paint; sparklines fill in; daily change chips show signed values; one ticker is selected by default and clicking another swaps the main chart (no flash on the switch), showing 'warming up' while sparse
result: [pending]

### 2. Leave the app running for a while against a persistent database (or seed a database with 1 to 30 days of snapshots) and open the P&L panel
expected: A continuous line across the whole history with the live dot at the right edge matching the header total; isolated dots only after a real outage
result: [pending]

### 3. Stop the backend while the page is open, wait 20 s, restart it, and do not reload
expected: Status pill goes green to yellow/red and back to green on its own with backoff; no flash storm on the baseline event; flashes pause while offline
result: [pending]

### 4. Emulate prefers-reduced-motion: reduce and watch a price tick, open the reset dialog and a toast
expected: Flash is a static 500 ms color with no fade, shimmer and pulse are static, dialog and toast do not animate
result: [pending]

### 5. Resize to 1280, 1024 and 768 px wide (tablet) and with a 7-figure portfolio total
expected: Layout stays usable; at 768 to about 950 px the header stats do not clip or overlap (02-UI-REVIEW flags that the header only wraps below md, not lg)
result: [pending]

### 6. Buy 2 shares, then attempt an oversized sell, using the trade bar against the real backend
expected: Buy confirms with the server fill price, cash drops, position row, heatmap tile and header update; the oversized sell shows 'Insufficient shares' inline and nothing changes
result: [pending]

### 7. Hold 1, 5 and 15 positions and watch the heatmap for a minute
expected: Tiles stay legible and do not reorder between ticks; one position fills the plot; tooltip, hover and selection look right
result: [pending]

### 8. Remove the selected watchlist row (mouse, then keyboard Tab to the row's select button and Enter) and Reset account from the header (confirm and cancel paths) after trading
expected: Selection moves to the row that took its place; the remove control is reachable by keyboard and by a screen reader; reset restores $10,000 cash, no positions, the default watchlist in PLAN order and a fresh P&L chart
result: [pending]

### 9. Profile a 10-ticker, 15-position session for 2 minutes in browser devtools
expected: No dropped-frame storms; sparklines, heatmap and charts update without layout thrash
result: [pending]

## Summary

total: 9
passed: 0
issues: 0
pending: 9
skipped: 0
blocked: 0

## Gaps
