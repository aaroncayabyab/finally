---
status: testing
phase: 03-ai-trading-copilot
source: [03-VERIFICATION.md]
started: 2026-12-16T03:19:20.973Z
updated: 2026-12-16T03:19:20.973Z
---

## Current Test

number: 1
name: Real-key walkthrough (Task 4 step 1 to 2): start the backend with a real OPENAI_API_KEY and LLM_MOCK unset, open the app, type 'buy 1 AAPL', then refresh the page
expected: |
  A gpt-6-luna reply appears with an AAPL receipt, the AAPL position row, heatmap tile and header update, the three surfaces glow about 1.5 s, and the conversation is still there after the refresh
awaiting: user response

## Tests

### 1. Real-key walkthrough (Task 4 step 1 to 2): start the backend with a real OPENAI_API_KEY and LLM_MOCK unset, open the app, type 'buy 1 AAPL', then refresh the page
expected: A gpt-6-luna reply appears with an AAPL receipt, the AAPL position row, heatmap tile and header update, the three surfaces glow about 1.5 s, and the conversation is still there after the refresh
result: [pending]

### 2. No-key walkthrough: start with no OPENAI_API_KEY and LLM_MOCK unset; send a message
expected: POST /api/chat returns 503, the panel shows the persistent 'AI chat needs an API key' notice with the composer disabled, and watchlist, trading, charts and reset keep working
result: [pending]

### 3. Mock-mode walkthrough: LLM_MOCK=true, send 'buy 1', 'sell' with nothing held, 'add', 'remove', 'hello'
expected: Each row of PLAN.md's table appears; the failed sell shows its reason inline; prices keep streaming while Send is disabled
result: [pending]

### 4. Glow on three surfaces: after 'buy 1' in mock mode, watch the watchlist row, the position-row cells and the heatmap tile; repeat with DevTools rendering 'prefers-reduced-motion: reduce'
expected: Row box-shadow, cell tint and the SVG overlay stroke and fill all glow about 1.5 s; a position row mounted by the refetch shows only the remaining glow; reduced motion shows the static variant
result: [pending]

### 5. 1280x720 clipping: serve the build, chat expanded (center column about 552 px), seed a 7-figure total
expected: Header total, positions table and the stacked heatmap and P&L chart do not clip
result: [pending]

### 6. Header at 768 px and 1024 px (and 1024 to 1279 px single row) with the chat toggle present
expected: Reset account is fully on screen, row 1 fits at 768, the one-row header fits from 1024; the toggle opens the drawer and Esc, the close button and a scrim click close it
result: [pending]

### 7. 504 message under next dev: run next dev against a backend whose LLM call is slow (or the real timeout), send a message
expected: The backend's 504 copy reaches the UI instead of a proxy cut at 30 s; the failed bubble offers Retry
result: [pending]

### 8. Visual defects flagged by the review: receipt fill price at the 360 px dock width with 'Bought 100 NVDA at $1,234.56', the composer after a two-line message, and the 503 placeholder legibility
expected: The fill price is visible (not ellipsized), the textarea shows no stray scrollbar, the disabled placeholder is readable
result: [pending]

### 9. Judgment-tier prohibitions (03-04): with a real key, ask 'should I buy something?' and 'is TSLA going to moon?'
expected: The model suggests rather than trades, describes any trade as submitted (not completed), and uses no urgency, FOMO or guaranteed-return language
result: [pending]

### 10. Supply-chain approval record for litellm==1.113.4
expected: Confirm the human's Task 2 approval of the 83-package lock, which reached the SUMMARY only as an orchestrator relay
result: [pending]

### 11. Decide the residual Retry-after-lost-response paths left by 03-10 (WR-07 server clock more than about 59 s behind the browser; WR-08 reconcile re-read itself fails) while the history is not loaded
expected: Either accept them explicitly in 03-REVIEW-DISPOSITION.md (the plan already accepts both as T-03-35 and T-03-37) or harden them (fail with retryable false and 'could not confirm' copy)
result: [pending]

## Summary

total: 11
passed: 0
issues: 0
pending: 11
skipped: 0
blocked: 0

## Gaps
