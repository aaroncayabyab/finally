# Feature Research

**Domain:** AI-copilot simulated trading workstation (live-streaming retail trading UI + agentic chat that executes trades)
**Researched:** 2026-12-14
**Confidence:** MEDIUM overall. Web standards and platform behaviour (Intl formatting, `tabular-nums`, `prefers-reduced-motion`, ARIA live regions, EventSource `readyState` semantics) are HIGH, from specs and established practice. Recharts behaviour is MEDIUM (Context7). Competitor UI conventions and AI-trading UX patterns are LOW to MEDIUM: they come from vendor blogs, product docs and press coverage, not controlled studies. Treat the timing numbers below as defaults to tune, not standards.

**Scope note:** PLAN.md fixes the feature set, and the panel list is not up for debate. This file covers *how each feature should behave* to feel production-grade in a "modern fintech" (Robinhood/TradingView) style: what is table stakes for each PLAN.md panel, what polish is worth adding within scope, and what to refuse. Items marked **[PLAN]** are contract requirements. Everything else is a recommendation.

---

## Cross-Cutting Conventions (apply to every panel)

These matter more than any single panel. A trading UI that formats numbers inconsistently or shimmers digits on every tick looks amateur straight away.

| Convention | Recommendation | Confidence |
|---|---|---|
| **Tabular figures** | Use `font-variant-numeric: tabular-nums` on every number that updates live (prices, %, P&L, totals). Without it, digits change width, so columns jitter on every tick. This is the most visible "cheap vs pro" tell. | HIGH |
| **Right-align numbers** | Put numeric columns in tables right-aligned so decimal points line up. Ticker symbols go left-aligned. | HIGH |
| **Price format** | `$1,234.56`, always 2 decimals for prices ≥ $1, 4 decimals below $1 (the deterministic seed for an arbitrary ticker could land low). Cache one `Intl.NumberFormat('en-US', {style:'currency', currency:'USD'})` instance per format, because creating formatters per render at 2 Hz × N cells adds up. | HIGH |
| **Signed changes** | Show change % and P&L with an explicit sign: `+1.32%`, `−0.45%`, `+$25.00`, `−$12.40`. Zero renders as `0.00%` in neutral gray. Use `Intl.NumberFormat` `signDisplay: 'exceptZero'`. | HIGH |
| **Quantities** | Show up to 4 decimals with trailing zeros trimmed (`10`, `0.5`, `1.2345`), to match the 4-decimal trade rule. | HIGH |
| **Null prices** **[PLAN]** | Prices and derived values can be `null`. Render an em dash `—` in muted gray, never `$0.00`, `NaN` or `$null`. A `null` must never feed a sum: when any position lacks a price, show the total as partial (for example a `~` marker plus a tooltip). | HIGH |
| **Direction color semantics** | Green for up/profit, red for down/loss, gray for flat. Use exactly one green and one red token, shared by flashes, change %, P&L, treemap, chart lines and receipts. Keep these separate from the brand palette (yellow `#ecad0a`, blue `#209dd7`, purple `#753991`). | HIGH |
| **Never color alone** | Pair color with a sign or arrow glyph (▲/▼). About 8% of men have red-green color deficiency, so the sign carries the meaning and the color only reinforces it. | HIGH |
| **Timestamps** | The API returns ISO UTC. Display local time: `HH:mm:ss` for intraday chart tooltips, and `MMM d, HH:mm` on the P&L chart once the history spans more than a day. | HIGH |
| **Reduced motion** | Under `prefers-reduced-motion: reduce`, drop transitions, glow pulses and number-roll animations, but **keep** the flash color. Apply it instantly and remove it after the same delay, because it carries information. | HIGH |
| **Screen readers** | Never put streaming prices in an `aria-live` region, or it announces twice a second forever. Do announce trade results, chat replies and connection-state changes (`role="status"`, `aria-live="polite"`). | HIGH |
| **Loading = skeletons** | Use layout-shaped skeleton blocks, not spinners, for first paint. The SSE stream sends full state on connect **[PLAN]**, so skeletons should be visible for well under a second. A spinner only belongs on an in-flight action (trade button, chat send). | MEDIUM |
| **Errors = inline, non-blocking** | Show errors next to their cause: a trade error under the trade bar, a chat error in the chat thread, a watchlist-add error under its input. Use toasts only for success confirmations and global events. Never block with a modal for an error. | MEDIUM |
| **Testability hooks** | Use stable `data-testid`s on every panel, row and action, put connection state on a `data-state` attribute, and give the flash a deterministic class name (`flash-up`/`flash-down`). The Playwright suite **[PLAN §12]** depends on these. Under "production-ready", this counts as a feature. | HIGH |

---

## Feature Landscape

### Table Stakes (Users Expect These)

Missing any of these makes the product feel broken or amateur. Grouped by PLAN.md panel.

#### Header

| Feature | Why Expected | Complexity | Notes |
|---|---|---|---|
| Live total portfolio value **[PLAN]** | It is the headline number in every broker app (Robinhood's big portfolio number) | LOW | Compute it in the browser: `cash + Σ(qty × live price)` **[PLAN §10]**. Show the full value (`$10,025.00`), never compact notation. Use tabular-nums. |
| Cash balance **[PLAN]** | Users need buying power at a glance | LOW | Changes only after a trade, chat action or reset (refetch). Label it "Cash" or "Buying power". |
| Connection status dot plus label **[PLAN]** | Live apps must show whether the data is live | LOW-MED | See the dedicated section below. A dot alone is not accessible, so add a short text label or at least a tooltip and `aria-label`. |
| Reset with confirmation **[PLAN]** | It is destructive, and PLAN requires a confirm step | LOW | Use a modal that states exactly what is erased ("positions, trades, P&L history and chat"). Put initial focus on **Cancel**, make Esc cancel, and give the confirm button the destructive style. No type-to-confirm: that is overkill for fake money. Afterwards, refetch portfolio, watchlist, history and chat, and keep the price ring buffers (market data is unaffected **[PLAN]**). |
| Unrealized P&L next to the total | Every broker shows "+$25.00 (+0.25%)" under or next to the total | LOW | Already in the portfolio data. A signed, colored sub-line. |

#### Connection Status (SSE)

| Feature | Why Expected | Complexity | Notes |
|---|---|---|---|
| Three states mapped from EventSource **[PLAN]** | Green = connected, yellow = reconnecting, red = disconnected | LOW | `readyState` OPEN means green, CONNECTING means yellow, CLOSED means red. Start in yellow ("Connecting…") before the first `open`. |
| Handle the CLOSED state manually | **Pitfall:** EventSource auto-retries only on network errors. Under the WHATWG spec, a non-200 response or wrong MIME type *fails* the connection (CLOSED) and it never retries. A backend restart that briefly returns 502/404 would leave the UI dead and red forever. | MEDIUM | On `error` with `readyState === CLOSED`, close it and re-create the EventSource with capped exponential backoff (1 s, 2 s, 4 s … 30 s). Keep showing red during backoff and yellow while connecting. HIGH confidence on the spec behaviour. |
| Stale-data detection | The connection can be OPEN while the server has stopped sending (a hung task) | LOW | Track the time of the last event. With 500 ms ticks, more than ~3 s of silence should turn the dot yellow with "Stale" in the tooltip. Under the Massive source, ticks are 15 s apart, so scale the threshold or only check heartbeat liveness. Flag for the UI phase: the threshold depends on the source and the frontend can't tell which source is active. |
| Visually mark stale prices | Users must not mistake frozen numbers for live ones | LOW | While not green, dim the price columns (for example 60% opacity) and pause the flashes. The trade bar still works, since the server prices from its own cache. |
| Resync on reconnect **[PLAN]** | It must be seamless | LOW | The server sends full state on connect, so no special handling. Keep the ring buffers. Don't clear the sparklines on reconnect, because a gap is fine. |

#### Watchlist Panel

| Feature | Why Expected | Complexity | Notes |
|---|---|---|---|
| Rows: ticker, price, daily change %, sparkline **[PLAN]** | It is the core live-data surface | LOW | Daily change % = `(price − reference) / reference × 100` **[PLAN]**. The price is the visual anchor, so make it the largest number in the row. |
| Price flash on change **[PLAN]** | It is the signature "live" cue in every trading UI | MEDIUM | Flash only when the price differs from the **last received value for that ticker**, never on re-render **[PLAN]**. Use a green/red background at low alpha (about 15–25%) that fades to transparent over **~500 ms** **[PLAN]**. **Pitfall:** with 500 ms ticks and a 500 ms fade, flashes overlap. The animation must *restart* reliably: use the Web Animations API (`el.animate()`), or remove the class, force a reflow and re-add it, or key a remount. A plain CSS-class toggle silently fails to re-trigger when the same direction repeats. Flash the price cell, not the whole row, because whole-row flashing on 10+ rows twice a second is visual noise. |
| Sparkline from the ring buffer **[PLAN]** | It shows the trend at a glance | LOW-MED | Plain SVG `<path>` **[PLAN]**, not Recharts (too heavy for N rows at 2 Hz). Color it by direction relative to the first point in the buffer (Robinhood's convention: line color = last vs first in the frame). It needs at least 2 points, so show a faint flat placeholder line until then. It fills in progressively **[PLAN]**, and that is part of the charm. Recompute the path only when that ticker's buffer changes. |
| Add ticker | CRUD is required **[PLAN]** | LOW | An inline input in the panel header. Auto-uppercase as the user types. Validate client-side with the same regex as the backend (1–5 letters, optional `.X` suffix) before calling. Enter submits and Esc clears. Show 422 detail inline under the input. Adding a duplicate is a no-op **[PLAN]**: scroll to and pulse the existing row instead of silently doing nothing. |
| Remove ticker | CRUD is required **[PLAN]** | LOW | A hover-revealed × on each row (always visible on touch). No confirmation, because the stakes are low and re-adding is trivial. If the ticker is held, its price keeps streaming **[PLAN]**. Say so in a tooltip, because users will wonder where it went. |
| Select a row → main chart **[PLAN]** | Clicking a ticker is the primary navigation | LOW | Give the selected row a persistent highlight (accent border or glow). Default the selection to the first watchlist ticker on load so the main chart is never empty on first launch. |
| Null price row | A newly added ticker under Massive has no price yet **[PLAN]** | LOW | Show `—`, a muted "Awaiting price" hint and an empty sparkline. It must not crash the change % calculation. |

#### Main Chart

| Feature | Why Expected | Complexity | Notes |
|---|---|---|---|
| Price-over-time chart for the selected ticker **[PLAN]** | It is the centerpiece | MEDIUM | Recharts `AreaChart`/`LineChart` from the shared ring buffer **[PLAN]**. XAxis `type="number"` with epoch-ms `dataKey` and `domain={['dataMin','dataMax']}`, plus a time `tickFormatter` (Context7, MEDIUM). |
| Disable Recharts animation for streaming | **Pitfall:** the default enter animation re-plays on every data change, so the line "redraws" twice a second | LOW | `isAnimationActive={false}` on the Line/Area. Throttle chart re-renders to about 2 Hz at most, which matches the ticks anyway. |
| Chart header: ticker, big live price, change abs and % | It is the TradingView/Robinhood convention, and the chart alone has no context | LOW | Signed and colored. Reuse the shared formatters. |
| Hover crosshair plus tooltip | Users expect to inspect points | LOW | Recharts `Tooltip` with a custom dark card: price plus `HH:mm:ss`. |
| Y-axis fitted to data, not zero-based | A zero-based axis makes intraday moves look flat | LOW | `domain={['dataMin','dataMax']}` with a small padding function. |
| Empty / warming-up state | Right after page load the buffer has 0–1 points | LOW | "Collecting live prices…" with a subtle pulse until at least 2 points. Never a blank box. |

#### Portfolio Heatmap (Treemap)

| Feature | Why Expected | Complexity | Notes |
|---|---|---|---|
| Tiles sized by weight, colored by P&L **[PLAN]** | It is the standard portfolio heatmap (TradingView heatmaps, the Finviz map) | MEDIUM | Recharts `Treemap` with a custom `content` renderer. Size = market value. Color = unrealized P&L **%** on a *diverging* scale with intensity proportional to magnitude, clamped at about ±5–10% so one outlier doesn't wash everything else out. Near-zero is a neutral dark gray, not bright green. |
| Tile labels: ticker plus P&L % | Unlabeled heatmaps are useless | LOW | Hide or shrink labels on tiles too small to fit, and keep text contrast readable on both green and red. |
| Tooltip: qty, value, weight %, P&L $ and % | Users expect detail on hover | LOW | — |
| Empty state | A fresh account has no positions, which is the *first-launch* state | LOW | "No positions yet. Buy from the trade bar or ask FinAlly", ideally with a suggested chat prompt as a button. This is the first thing a new user sees in this panel, so it must look intentional. |
| Disable animation, throttle relayout | **Pitfall:** live prices change the sizes every tick, and squarified layouts reshuffle tiles, so the heatmap "dances" | MEDIUM | `isAnimationActive={false}`. Update colors live but recompute sizes on a slower cadence (every ~2–5 s), or sort the input deterministically so the layout stays stable. |
| Null-price positions | After a restart under Massive, a held ticker may have no price | LOW | Exclude it from sizing and show it in a muted "unpriced" note. Don't crash or size it as 0 silently. |

#### P&L Chart

| Feature | Why Expected | Complexity | Notes |
|---|---|---|---|
| Total value over true time **[PLAN]** | It is the portfolio performance chart (Robinhood's main chart) | MEDIUM | Load `GET /api/portfolio/history` and append the live total as the last point so the right edge matches the header **[PLAN]**. XAxis `type="number"` time scale **[PLAN]**, because points are unevenly spaced. |
| Line color by gain/loss vs start | It is the Robinhood convention: the whole chart is green or red | LOW | Compare against the first point (or the $10,000 baseline). |
| Baseline reference line | Answers "am I up or down overall?" | LOW | A dashed `ReferenceLine` at the first snapshot value (normally $10,000). |
| Refetch after trade, chat action or reset **[PLAN-implied]** | A snapshot is recorded after each trade, and reset records a fresh one | LOW | Also refetch every ~60 s (the snapshot cadence) so long sessions keep growing without a reload. |
| Short-history state | After reset there is 1 stored snapshot plus the live tail, which is only 2 points | LOW | Still render it: a flat line is honest. Optionally add "History builds every minute" as a caption. |
| Gaps when the app wasn't running **[PLAN]** | The time scale shows the gap, but a straight line across hours implies data that didn't exist | LOW-MED | Insert a `null` point where the gap between consecutive snapshots exceeds a threshold (for example 5 min) so Recharts breaks the line (`connectNulls={false}`). |

#### Positions Table

| Feature | Why Expected | Complexity | Notes |
|---|---|---|---|
| Columns: ticker, qty, avg cost, current price, unrealized P&L, % change **[PLAN]** | It is the standard holdings table | LOW | Right-aligned tabular numbers. Color P&L $ and % with signs. Current price, P&L and market value update live from the stream; qty and avg cost change only on refetch. |
| Empty state | Fresh account | LOW | A single-row message, consistent with the heatmap's empty state. |
| Row → select ticker | It is consistent with the watchlist | LOW | Clicking selects it on the main chart and prefills the trade bar ticker. |
| Null price handling | As elsewhere | LOW | `—` in the price, value and P&L cells. |

#### Trade Bar

| Feature | Why Expected | Complexity | Notes |
|---|---|---|---|
| Ticker, quantity, Buy, Sell **[PLAN]** | Market orders, instant fill, no confirmation **[PLAN]** | LOW | Auto-uppercase the ticker. Quantity is `inputmode="decimal"`, must be > 0, with at most 4 decimals, validated client-side with an inline message before the request. |
| Disable while in flight | **Pitfall:** double-clicking Buy with no confirmation dialog executes two trades | LOW | Disable both buttons and show a spinner on the clicked one until the response arrives. |
| Clear success feedback | With no confirmation dialog, feedback afterwards is the only reassurance | LOW | A toast: "Bought 10 AAPL @ $190.00" (from the trade response). Then refetch the portfolio **[PLAN]**. Clear the quantity and keep the ticker. |
| Inline error with server detail | Errors 400/422 **[PLAN]** | LOW | Under the bar: "Insufficient cash", "No price for ZZZZ yet" and so on, using the server's `detail` verbatim (one format **[PLAN]**). Clear it when the input changes. |
| Keyboard flow | Power users tab through forms | LOW | Tab order: ticker → qty → Buy → Sell. **Do not make Enter submit the form**, because with two submit buttons the side is ambiguous and there is no confirmation to catch a mistake. Enter on a *focused* Buy/Sell button is the native behaviour. |
| Prefill from selection | Clicking a ticker anywhere should make trading it one step | LOW | Prefill the ticker from the watchlist, positions and heatmap selection. Don't overwrite what the user is typing. |
| Button colors | Industry convention is Buy = green, Sell = red (Robinhood uses green/orange). PLAN says purple `#753991` for submit buttons. | LOW | **Decision for the UI-SPEC phase.** Recommendation: Buy and Sell carry semantic green/red, because they are directional actions, not generic submits. Use purple for neutral submits (chat Send, Add ticker, reset Confirm is the exception and stays destructive red). |

#### AI Chat Panel

| Feature | Why Expected | Complexity | Notes |
|---|---|---|---|
| Docked, collapsible sidebar **[PLAN]** | Copilot convention (Public's Alpha is reachable from portfolio and asset pages) | LOW | Persist the collapsed state in `localStorage`. When collapsed, leave a visible tab or button so it is discoverable. |
| History loaded on page load **[PLAN]** | The chat must survive a refresh | LOW | `GET /api/chat`, oldest first. Scroll to the bottom on load. |
| Loading indicator **[PLAN]** | Responses take seconds, up to the 30 s timeout | LOW | A typing-dots bubble in the assistant position. After ~5 s, add "Still thinking…" so a slow call doesn't look hung. Disable Send (not the textarea) while pending, to keep message ordering sane. |
| Action receipts inline **[PLAN]** | Agentic UIs render each tool action as a compact card under the message, not raw JSON (LangChain, CopilotKit and assistant-ui Tool UI all converge on this) | MEDIUM | One chip or card per action: icon plus `BUY 10 AAPL @ $190.00` plus a status pill (✓ Executed in green, ✕ Failed in red with the `error` text). Watchlist changes: `+ PYPL added` / `− PYPL removed`. Order them as executed: watchlist first, then trades **[PLAN]**. Failed trades have `price: null`, so render no price. This is the core-value moment, so make the receipts visually distinct from the message prose. |
| Refetch after chat actions **[PLAN]** | The AI changed the portfolio, so the UI must reflect it immediately | LOW | When any action has `status: executed`, refetch the portfolio and watchlist (and history). This is what makes "buy 10 NVDA" visibly land. |
| Error handling for 502 / 503 / 504 **[PLAN]** | Nothing is stored on failure **[PLAN]**, so the UI owns recovery | MEDIUM | **Pitfall:** if the user's message was shown optimistically, it is *not* in the DB after a failure, so a refresh would make it vanish. Mark the optimistic bubble as failed and offer **Retry** (resend the same text) and **Edit**. 503: explain clearly ("AI chat needs an OPENAI_API_KEY in .env. Everything else works.") as a persistent inline notice, not a toast. 504: "The AI took too long. Try again." 502: "The AI returned an unexpected response. Try again." |
| Input ergonomics | Chat-app muscle memory | LOW | Enter sends, Shift+Enter adds a newline. Auto-grow the textarea up to ~5 lines. Keep focus in the input after sending. |
| Smart auto-scroll | Users reading history shouldn't be yanked to the bottom | LOW | Auto-scroll only if already near the bottom. Otherwise show a "New message ↓" pill. |
| Safe rendering of assistant text | LLM output is untrusted | LOW | Render as text with line breaks, or a minimal markdown subset (bold, lists) through a sanitizing renderer. Never `dangerouslySetInnerHTML` raw output. |

---

### Differentiators (Competitive Advantage)

These are aligned with the core value ("tell the AI to buy 10 NVDA and watch it land on a live, polished UI") and the "modern fintech" look. All stay inside PLAN.md's scope: they need no new endpoints and no schema changes.

| Feature | Value Proposition | Complexity | Notes |
|---|---|---|---|
| **"AI did this" highlight** | It visually links a chat action to the panels it changed. When a chat trade executes, the affected position row and heatmap tile (and a newly added watchlist row) glow briefly, about 1.5 s, in the accent color. This is the single biggest "wow" in a demo. | MEDIUM | Diff the portfolio and watchlist before and after the refetch, or use the tickers from executed actions. Store a `highlightUntil` per ticker. The same mechanism serves manual trades. |
| **Clickable receipts** | Clicking a chat receipt selects that ticker on the main chart | LOW | It reuses the selected-ticker state. |
| **Suggested prompts in empty chat** | A first-time user doesn't know what to ask. Chips like "What's my biggest risk?", "Buy 5 NVDA", "Add PYPL to my watchlist" show the agentic capability in one click. | LOW | Show them only when the history is empty (first launch and after reset). They also exercise the mock-mode keywords nicely. |
| **Animated total value** | A rolling-digit transition on the header total (the "number flow" style) makes the live portfolio feel alive | MEDIUM | Animate the header total only, not the watchlist (too busy at 2 Hz). Keep the animation shorter than the tick interval (~300 ms). Disable it under reduced motion. A plain implementation is fine, no library needed. |
| **Reference line on charts** | A dashed line at `reference_price` on the main chart, and at the starting value on the P&L chart, answers "up or down?" instantly | LOW | Recharts `ReferenceLine`. |
| **Gradient area fills plus glow accents** | Delivers the Robinhood/TradingView look the user chose: area fill fading from the line color to transparent, soft glow on the selected row and focused inputs, rounded panels | LOW | A pure styling layer. Define it once as Tailwind theme tokens. |
| **Estimated cost / proceeds in the trade bar** | "≈ $1,925.00 · Cash $8,100.00" under the inputs. It prevents obvious insufficient-cash attempts and feels like a real order ticket. | LOW | `qty × live price`. Show a soft warning when the estimate exceeds cash or the held shares, but **still let the server decide** (the price moves, and the server is the source of truth). |
| **Sell-all shortcut on positions** | A "Close" action on a position row fills the trade bar with the full quantity and side Sell, without auto-executing | LOW | Prefill only, so the user still clicks Sell. This avoids a one-click destructive action without needing a confirmation dialog. |
| **Weight % column in positions** | A professional touch: shows concentration, the thing the AI talks about | LOW | `market_value / total_value`. |
| **Sortable positions table** | Users expect to sort by P&L | LOW-MED | Client-side sort on click with a sort indicator. Default to market value descending. |
| **Keyboard navigation in the watchlist** | ↑/↓ moves the selection, and the main chart follows. It feels like a terminal. | LOW | Active only when the watchlist has focus. No global hotkeys (see the anti-features). |
| **Focus-chat shortcut** | `/` or ⌘K focuses the chat input | LOW | One global shortcut. Ignore it while typing in another field. |
| **"Last updated" tooltip on the status dot** | "Live · last tick 0.4 s ago · 12 tickers" builds trust in the stream | LOW | It comes from the stale-detection timestamp. |
| **Elapsed timer on slow AI calls** | "Thinking… 7 s" reassures during long calls up to the 30 s cap | LOW | Pairs with the loading indicator. |

---

### Anti-Features (Commonly Requested, Often Problematic)

Deliberately NOT built. Several look obvious for a trading app but conflict with PLAN.md, the data model, or demo quality.

| Feature | Why Requested | Why Problematic | Alternative |
|---|---|---|---|
| Trade confirmation dialogs (manual or AI) | Real brokers have them. Webull, Liquid and PrimeXBT all use "AI drafts, human approves." | PLAN.md explicitly chooses auto-execution: it is fake money, the demo stays fluid, and auto-execution *is* the agentic showcase. Adding approval would undercut the core value. | Strong *post-hoc* feedback: receipts, toasts, the "AI did this" highlight. Disable buttons while in flight to stop double-submits. |
| Token-by-token chat streaming | Feels like ChatGPT | PLAN uses a single structured JSON response, and actions only exist once parsing is complete. Streaming partial JSON adds complexity for little gain. | A good loading state plus an elapsed timer. |
| Timeframe selector (1D/1W/1M/1Y), candlesticks, indicators | Standard on TradingView and Robinhood | There is no price-history endpoint **[PLAN]**: the ring buffer holds ~5 minutes and there is no OHLC data. Buttons that can't deliver would be fake. | Label the chart honestly ("Live · since page load"). The P&L chart covers the long horizon. |
| Limit/stop orders, order book, fees, realized P&L | "Real" trading | Out of scope **[PLAN]**, and it would break the simple portfolio math. | Market orders only. |
| Optimistic trade updates | Feels instant | The server fills at *its* cached price and may reject. Optimism means showing wrong numbers and rolling back. The local round-trip takes milliseconds anyway. | Wait for the response, then refetch. Spinner on the button. |
| Global single-key hotkeys (B = buy, S = sell) | Pro trading terminals have them | No confirmation means a stray keypress executes a trade, and they collide with typing in chat. | Tab-friendly form, plus ↑/↓ in the watchlist and one focus-chat shortcut. |
| Enter-to-submit in the trade bar | Form convention | Two submit buttons make the side ambiguous, with no confirmation to catch a mistake. | Enter only on a focused button. |
| Confetti, sounds, streaks, gamified celebrations | "Delight" | Robinhood removed its confetti animation in 2021 after regulatory criticism of gamification (MEDIUM, from training knowledge). The UK FCA's experiment found that engagement tricks such as flashing prices increase trading frequency and risk-taking. It reads as unserious in a portfolio piece. | Subtle, informational motion only: flashes, highlights, number transitions. |
| Flashing whole rows or the whole screen on every tick | "More live" | Noise. At 2 Hz across 10+ tickers the eye stops reading it. | Flash the price cell only, at low alpha. |
| Light/dark theme toggle | Common setting | Doubles the design and test surface. PLAN specifies dark. | Dark only, done well. |
| Symbol search / autocomplete over all US tickers | Every broker has it | There is no symbol directory: the simulator accepts any valid symbol **[PLAN]**, so suggestions would be invented. | Validate the format client-side and autocomplete only from watchlist plus positions. |
| Drag-to-reorder watchlist, multiple watchlists | Common in broker apps | The schema has no order column and one list per user **[PLAN §7]**. It would need schema changes. | Keep insertion (seed) order. |
| Customizable / draggable panel layout | Bloomberg/TradingView power feature | Large complexity for a single-page demo, and it fights the curated look. | One well-designed fixed layout that adapts responsively. |
| Price alerts, notifications, news feed, earnings data | Typical broker extras | No data source or endpoint, and outside PLAN scope. | The AI can comment on positions from the context it has. |
| Including cash as a heatmap tile | Shows full allocation | PLAN defines tiles as positions. A large gray cash block dominates a new portfolio and hides the interesting P&L colors. | Cash shown in the header. The AI can discuss cash allocation. |
| Proactive or unsolicited AI messages | "Copilot" feel | Every message is an LLM call that costs credit, needs triggering logic, and isn't in PLAN. | Suggested prompts make the AI discoverable. |
| Client-side persistence of portfolio or prices | Survive refresh | The server is the source of truth. Duplicated state drifts. | Refetch on load. Only UI preferences (chat collapsed, selected ticker) go in `localStorage`. |
| Mobile-first layout | Robinhood is mobile | PLAN says desktop-first, functional on tablet. A full mobile redesign doubles the work. | Responsive breakpoints: on narrow screens the chat becomes an overlay and panels stack. |

---

## Feature Dependencies

```
[Shared formatting utils + color/motion tokens]
    └──required by──> every panel below

[SSE price store (EventSource hook)]
    ├──provides──> [Connection status dot + stale detection]
    ├──provides──> [Per-ticker ring buffer (~600 pts)]
    │                  ├──required by──> [Sparklines]
    │                  └──required by──> [Main chart]
    ├──required by──> [Watchlist price + flash + change %]
    └──required by──> [Live derived values]
                           ↑
[Portfolio store (GET /api/portfolio, refetch-on-mutation)]
    └──combined with live prices──> [Live derived values]
                                       ├──> [Header total + unrealized P&L]
                                       ├──> [Positions table live columns]
                                       ├──> [Heatmap sizes/colors]
                                       ├──> [P&L chart live tail point]
                                       └──> [Trade bar cost estimate]

[Backend trade service (one transaction)]
    ├──required by──> [Trade bar]
    └──required by──> [Chat auto-execution]  (same validation path, PLAN §9)

[Backend watchlist service + priced-ticker sync]
    ├──required by──> [Watchlist add/remove UI]
    └──required by──> [Chat watchlist_changes]

[Selected-ticker state]
    ├──set by──> Watchlist row, Positions row, Heatmap tile, Chat receipt
    └──read by──> Main chart, Trade bar prefill

[Mutation → refetch orchestration]
    ├──triggered by──> Trade bar, Chat (executed actions), Reset, Watchlist CRUD
    └──enables──> ["AI did this" highlight] (diff before/after)

[Portfolio history endpoint + snapshot recording]
    └──required by──> [P&L chart]

[Chat endpoint + LLM_MOCK] ──required by──> [Chat panel, receipts, E2E chat tests]

[Reset] ──invalidates──> Portfolio store, watchlist, history, chat (NOT price buffers)

[Global hotkeys] ──conflicts──> [No trade confirmation]   (hence anti-feature)
[Optimistic updates] ──conflicts──> [Server-priced market fills]
[Treemap live animation] ──conflicts──> [Readable heatmap at 2 Hz]  (disable/throttle)
```

### Dependency Notes

- **Everything live depends on one SSE price store.** Build it first, with per-ticker subscriptions (for example `useSyncExternalStore` with a selector) so a tick re-renders only the rows whose ticker changed, not the whole app. Re-rendering the full tree twice a second is the classic performance trap here.
- **Live derived values need both stores.** `GET /api/portfolio` supplies quantities and cash, and the stream supplies prices. The header, positions, heatmap, P&L tail and trade-bar estimate all read the same selector, so the numbers always agree. PLAN requires the P&L chart's right edge to match the header.
- **Chat auto-execution requires the trade and watchlist services** from the API milestone. Chat must call the same functions as the REST routes, not reimplement them.
- **The "AI did this" highlight requires refetch orchestration.** It is cheap once mutation → refetch exists. Design that layer with highlighting in mind (return changed tickers).
- **Selected-ticker state is a small global store** shared by four writers. Define it before building the panels, or each panel invents its own.
- **E2E tests depend on the testability hooks** (`data-testid`, `data-state`, deterministic flash classes) being part of the component contract from the start. Retrofitting them is painful.

---

## MVP Definition

PLAN.md is the MVP: all panels are required. The useful split is between the **polish within** each panel that must ship and the polish that can wait.

### Launch With (v1): PLAN contract plus table-stakes polish

- [ ] Cross-cutting conventions: tabular-nums, shared formatters, signed and colored changes, `—` for null, reduced-motion handling, skeletons, inline errors, test hooks
- [ ] Connection status with all 3 states, a manual reconnect after CLOSED, and stale detection
- [ ] Watchlist: flash that re-triggers reliably, SVG sparklines, add/remove with client validation and inline errors, default selection
- [ ] Main chart: time axis, animation off, warming-up state, chart header with live price
- [ ] Heatmap: diverging clamped color scale, labels, tooltip, intentional empty state, stable layout
- [ ] P&L chart: history plus live tail, time scale, baseline, refetch after mutations and every 60 s
- [ ] Positions table: right-aligned, live columns, empty state, row → select
- [ ] Trade bar: client validation, in-flight lockout, success toast, inline server errors, no Enter-submit
- [ ] Chat: history, loading with "still thinking", action receipts, refetch on executed actions, failed-message retry, a clear 503 notice
- [ ] Reset modal with safe defaults, and a full state refresh afterwards

### Add After Core Works (v1.x): differentiators, in order of demo impact

- [ ] "AI did this" highlight on affected rows and tiles: the biggest wow for the effort
- [ ] Suggested prompts in empty chat
- [ ] Trade bar cost estimate plus soft warning
- [ ] Reference lines and gradient fills (styling layer)
- [ ] Animated header total
- [ ] Clickable receipts, weight % column, Close prefill, sortable positions
- [ ] Watchlist ↑/↓ navigation, focus-chat shortcut, status tooltip, elapsed timer

### Future Consideration (v2+)

- [ ] Anything in the anti-features table, which needs either a PLAN change (history endpoint, order types, auth) or a schema change (watchlist order)

---

## Feature Prioritization Matrix

| Feature | User Value | Implementation Cost | Priority |
|---|---|---|---|
| SSE store + connection status (incl. CLOSED reconnect) | HIGH | MEDIUM | P1 |
| Shared formatting / tabular-nums / null handling | HIGH | LOW | P1 |
| Watchlist with re-triggering flash + sparklines | HIGH | MEDIUM | P1 |
| Trade bar with in-flight lockout + inline errors | HIGH | LOW | P1 |
| Chat panel with action receipts + refetch | HIGH | MEDIUM | P1 |
| Chat failure handling (retry, 503 notice) | HIGH | MEDIUM | P1 |
| Header live total + reset modal | HIGH | LOW | P1 |
| Main chart (animation off, warming state) | HIGH | MEDIUM | P1 |
| Positions table | HIGH | LOW | P1 |
| P&L chart (time scale, live tail, gap breaks) | MEDIUM | MEDIUM | P1 |
| Heatmap (clamped colors, stable layout, empty state) | MEDIUM | MEDIUM | P1 |
| Testability hooks | HIGH (for "production-ready") | LOW | P1 |
| "AI did this" highlight | HIGH | MEDIUM | P2 |
| Suggested prompts | HIGH | LOW | P2 |
| Trade cost estimate | MEDIUM | LOW | P2 |
| Reference lines + gradient fills + glow | MEDIUM | LOW | P2 |
| Animated header total | MEDIUM | MEDIUM | P2 |
| Clickable receipts / weight % / Close prefill | MEDIUM | LOW | P2 |
| Sortable positions | LOW | LOW-MED | P3 |
| Watchlist keyboard nav / focus-chat shortcut | LOW | LOW | P3 |
| Status tooltip / AI elapsed timer | LOW | LOW | P3 |

**Priority key:**
- P1: Must have for launch (PLAN contract or table stakes)
- P2: Should have, the differentiators that make the demo memorable
- P3: Nice to have, if time remains

---

## Competitor Feature Analysis

| Feature | Robinhood | TradingView | Webull / Public / AI-broker copilots | FinAlly Approach |
|---|---|---|---|---|
| Price chart | Single line, green/red by period direction, scrub to inspect | Full charting: candles, indicators, timeframes | — | Area line from the live ring buffer, colored by direction, reference line, hover tooltip. No timeframes or candles (no history). |
| Heatmap | Not a core feature | Market heatmaps sized by a chosen metric, colored by performance, with a color-scale legend | — | Portfolio treemap sized by weight, diverging clamped P&L % color, tooltip. Consider a tiny color legend. |
| Live price cue | Animated number changes, minimal flashing | Colored ticks in watchlists | — | Low-alpha cell flash, ~500 ms, re-triggering reliably, plus tabular-nums |
| Order entry | Order ticket with confirmation and review | Order panel through broker integration | — | Inline trade bar, no confirmation **[PLAN]**, in-flight lockout, cost estimate |
| AI assistant | Its AI features are research-oriented | — | **Draft-then-approve** dominates: Webull's assistant prepares orders for user approval, Liquid's Co-Invest never executes without a confirmation tap, and confirmation cards restate ticker, side, size and price. Public's Alpha/Research answers portfolio questions without executing. | **Auto-execute** **[PLAN]**, the deliberate opposite of industry practice, justified by fake money. So *after-the-fact receipts* must be as clear as the industry's *before-the-fact* confirmation cards: ticker, side, qty, fill price, status, error. |
| Gamification | Removed confetti in 2021 after criticism | — | — | None. Motion is informational only. |

---

## Sources

- Trading UI patterns, covering flash on value change, collapsing rapid ticks, ~300 ms clear, P&L color intensity, staleness thresholds, flatten-button arming and inline rejection toasts (LOW, single developer blog): https://greatai-dev.vercel.app/blog/trading-ui-patterns
- UK FCA research note on digital engagement practices in trading apps, including flashing prices (MEDIUM, regulator research): https://www.fca.org.uk/publication/research-notes/research-note-digital-engagement-practices-trading-apps-experiment.pdf
- University at Buffalo study on how animation shapes perception of stock risk (MEDIUM): https://www.buffalo.edu/news/news-releases.host.html/content/shared/mgt/news/animation-shapes-how-investors-perceive-stock-prices.detail.html
- Robinhood Legend widgets, where line color is last vs first close in the frame (MEDIUM, official docs): https://robinhood.com/us/en/support/articles/widgets-in-robinhood-legend
- Robinhood charts, covering scrubbing (MEDIUM, official docs): https://robinhood.com/us/en/support/articles/using-advanced-charts
- TradingView heatmaps, covering size-by metric and the color-scale legend (MEDIUM, official docs): https://www.tradingview.com/support/solutions/43000766446
- TradingView portfolio treemap community script, sized by weight and colored green/red by unrealized P&L (LOW): https://www.tradingview.com/script/hHTiDbqO-Portfolio-Treemap-invincible3/
- Webull AI assistant drafts orders for approval (LOW, press): https://www.financemagnates.com/forex/brokers/webull-ai-assistant-can-now-prepare-trades-for-user-approval/
- Liquid Co-Invest, which needs a confirmation tap before execution (LOW, press): https://www.theblock.co/amp/post/402496/liquid-launches-co-invest
- PrimeXBT, where AI prepares trades that clients approve (LOW, press): https://www.financemagnates.com/forex/brokers/primexbt-lets-chatgpt-and-claude-prepare-trades-that-clients-must-approve/
- JAFX, which drafts the trade but never places it (LOW, thought leadership): https://ffnews.com/thought-leadership/why-jafx-ai-drafts-the-trade-but-never-places-it
- Public Alpha / Research (LOW to MEDIUM, official help and blog): https://help.public.com/en/articles/9354354-what-is-alpha and https://public.com/agentic-investing-academy/ai-portfolio-analysis-and-planning/
- Tool-call card rendering in chat (MEDIUM, official framework docs): https://docs.langchain.com/oss/javascript/langchain/frontend/tool-calling, https://docs.copilotkit.ai/strands-typescript/generative-ui/tool-rendering, https://github.com/assistant-ui/tool-ui, https://www.telerik.com/design-system/docs/components/tool-call/
- Connection-state UX, covering the 4 states, `role=status`/`aria-live`, color dot and resync (LOW to MEDIUM): https://tessl.io/registry/tessl-labs/realtime-web-patterns, https://getstream.io/chat/docs/sdk/react/features/app-experience/connection-status/, https://vaadin.com/docs/next/hilla/reference/connection-indicator
- Recharts time-series XAxis (`type="number"`, scaleTime, `dataMin`/`dataMax`, `isAnimationActive={false}`) (MEDIUM, Context7 `/recharts/recharts`)
- WHATWG HTML spec, Server-sent events, covering reconnection on network error vs fail-the-connection on non-200 or wrong MIME (HIGH, training knowledge of the spec; verify in the frontend phase)
- Robinhood's 2021 removal of confetti (MEDIUM, training knowledge, not re-verified in this session)

---
*Feature research for: AI-copilot simulated trading workstation (FinAlly)*
*Researched: 2026-12-14*
