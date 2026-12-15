---
status: testing
phase: 01-backend-trading-api
source: [01-VERIFICATION.md]
started: 2026-12-15T17:10:00Z
updated: 2026-12-15T17:10:00Z
---

## Current Test

number: 1
name: "Decision D-1 (formerly review WR-01, cent-rounding drift): accept or fix per-trade cent rounding of cash"
expected: |
  Either record the drift as accepted (extends AR-01 / T-01-13 in 01-SECURITY.md) or schedule keeping cash at 6 decimals so total value is invariant under a trade
awaiting: user response

## Tests

### 1. Decision D-1 (formerly review WR-01, cent-rounding drift): accept or fix per-trade cent rounding of cash
expected: Either record the drift as accepted (extends AR-01 / T-01-13 in 01-SECURITY.md) or schedule keeping cash at 6 decimals so total value is invariant under a trade
result: [pending]

### 2. Decision D-2 (review WR-02, DNS rebinding past the same-origin guard): add a Host allowlist or accept the residual risk
expected: Either a decision to add a Host allowlist (localhost, 127.0.0.1, [::1], plus FINALLY_ALLOWED_ORIGINS hosts) or an explicit acceptance
result: [pending]

### 3. Decision D-3 (new review WR-01): where to settle the Portfolio.trade contract for the Phase 3 chat executor
expected: Either correct the Portfolio.trade docstring now to say callers must pass TradeRequest-validated input, or harden apply_trade to reject zero, negative, NaN and over-precise quantities, or carry it explicitly into the Phase 3 plan (CHAT-04)
result: [pending]

## Summary

total: 3
passed: 0
issues: 0
pending: 3
skipped: 0
blocked: 0

## Gaps
