# Phase 02 — UI Review

**Audited:** 2026-12-15
**Baseline:** 02-UI-SPEC.md (approved design contract)
**Screenshots:** not captured. No dev server answered on localhost:3000, 5173, 8080 or 8000, and binding a port may be blocked in this sandbox. Every finding below comes from reading the code. Nothing was verified visually, and the layout findings are inferences from the CSS.
**Interaction captures:** off (workflow.ui_interaction_capture is false). Interaction findings are code-derived.

---

## Pillar Scores

| Pillar | Score | Key Finding |
|--------|-------|-------------|
| 1. Copywriting | 3/4 | Nearly every contract string is present verbatim. Load-error sentences render as 20px headings, and the optional "Delayed" state is absent. |
| 2. Visuals | 3/4 | Focal order and primitives follow the spec. Heatmap tiles can't be reached by keyboard, the main-chart "Live" dot stays green when offline, and the selected-row glow on `<tr>` is unlikely to render. |
| 3. Color | 3/4 | Accent is confined to its reserved uses and tokens are single-sourced. The chart caption dot ignores connection state, and 60/30/10 was not verified visually. |
| 4. Typography | 4/4 | Exactly four sizes (`text-xs`, `text-sm`, `text-xl`, `text-[28px]`), and the only weight class used is `font-semibold` (19 uses). No stray weights. |
| 5. Spacing | 3/4 | Seven 14px skeleton bars were left in despite the checker flag, plus several off-scale 6px/2px values. The header wrap breakpoint (md) disagrees with the spec. |
| 6. Experience Design | 3/4 | Loading, empty, error and partial states are covered, but the header likely overflows at 768–~950px, tiles aren't keyboard-operable, and only prices dim when offline. |

**Overall: 19/24**

---

## Top 3 Priority Fixes

1. **Header does not wrap at 768–1023px (WARNING, probable BLOCKER on tablet)** — `features/header/Header.tsx:87` only switches to two rows below `md` (768px). The spec wraps at 768–1023px. Brand, three stats (the 28px total, cash, P&L with %), a 148px pill and the Reset button need roughly 900–950px on one row. Between 768px and about 950px the stats group will clip or squeeze, and it holds the app's focal number. Fix: move the wrap breakpoint from `md:` to `lg:` (`lg:h-16 lg:flex-nowrap lg:py-0`, `lg:order-none lg:w-auto`), then check at 768px and 1024px.
2. **Heatmap tiles are mouse-only (WARNING)** — `features/heatmap/Heatmap.tsx:~239`. Each tile is an SVG `<g onClick>` with no `tabIndex`, `role="button"` or key handler, so keyboard and screen-reader users can't select a holding from the map. The positions table is a fallback, but the spec says tile click selects. Fix: add `role="button"`, `tabIndex={0}`, `aria-label` (ticker and signed %), `aria-pressed`, and an Enter/Space handler, with a focus ring.
3. **Connection state is only partly reflected in the chart panels (WARNING)** — the main chart caption dot (`features/chart/MainChart.tsx:289`) is always `bg-up` and always reads "Live · since page load", even when the pill says "Offline · retrying". Only `FlashPrice` dims to 60% (`components/FlashPrice.tsx:74`). Sparklines, change chips and chart lines stay at full strength, so stale data looks live. Fix: drive the caption dot and text from `useConnStatus()` (warn or down dot, "Paused" or "Reconnecting…"), and apply the 60% dim to the change chips and sparklines too.

Further fixes, in descending priority:

4. **Error copy rendered as headings** — `PanelState` always renders `heading` as a 20px/600 `<h3>` (`components/Panel.tsx:~88`). The load-error strings ("Couldn't load your portfolio. Check that the server is running, then retry.") are passed as `heading`. In the 288px heatmap and P&L panels that is a long, bold, multi-line block. Split into a short heading ("Couldn't load your portfolio") and a Body line.
5. **Skeleton bars off the 4px grid** — `h-3.5` (14px) in `WatchlistPanel.tsx:47,51`, `PositionsTable.tsx:44-48` and `FlashPrice.tsx:66`. The spec checker flagged this and said to use 12px or 16px. Change to `h-3` or `h-4`.
6. **Selected-row glow on positions `<tr>`** — `PositionsTable.tsx:~76` applies `glow-selected` (a `box-shadow`) to a `<tr>` in a `border-collapse` table. Browsers generally don't paint box-shadow there, so the glow is likely missing. Only the 2px bar and `bg-raised` show. Put the glow on the first `<td>`, or use an inset `box-shadow` on cells.
7. **Buy/Sell label width shift** — "Buy AAPL" becomes "Buying…" with no fixed width (`TradeBar.tsx`, `Button.tsx`), against the spec rule "width does not change". It also pushes the `flex-1` message area. Add a `min-w` sized to the longest label.
8. **Positions skeleton has 5 cells for 6 columns** (`PositionsTable.tsx:42-50`). Match the real column structure.
9. **Optional "Delayed" stale-stream state** (spec Open Decision 9) was not adopted. It is acceptable, but record the decision.

---

## Detailed Findings

### Pillar 1: Copywriting (3/4)

Verified by grep, with one hit each for the major contract strings: "Keep my account", "Awaiting price", "History builds every minute.", "Not shown, awaiting price:", "Collecting live prices…", "Nothing selected", "Awaiting first price for {T}", "Your watchlist is empty", "No positions yet", "Nothing to map yet", "Couldn't remove…", "Couldn't reach…" (`NETWORK_ERROR`), "Reset failed…", "Account reset to $10,000" (`ResetDialog.tsx`), and "Holdings map" / "Portfolio value" titles. The remove tooltip "You hold AAPL, so its price keeps streaming." is present (`WatchlistRow.tsx`, `title`). Buy/Sell labels interpolate the ticker with "Buying…" / "Selling…" in flight. Watchlist "Add ticker" has `aria-label="Add ticker to watchlist"` and "Adding…". Server `detail` is shown verbatim. No generic "Submit/OK/Cancel" labels.

Deviations:
- The load-error sentences are passed as `heading` to `PanelState` (`WatchlistPanel.tsx:~87`, `Heatmap.tsx:~66`, `PositionsTable.tsx:~110`, `PnlChart.tsx:~139`) and render at Heading size. The spec's Typography table reserves Heading for "empty-state heading"; the error sentence is meant to be prose.
- "Delayed" is not implemented (0 grep hits). Permitted as a planner decision, but the stale-stream case then has no distinct copy.
- The main chart caption says "Live · since page load" unconditionally (`MainChart.tsx:~292`), which is false while the pill reads Offline.

### Pillar 2: Visuals (3/4)

Positives: the focal order is honored. Only the header total uses Display 28 (`Header.tsx:98`). The main chart is the only blue gradient. Buy/Sell are the only green and red filled blocks. Every icon-only control goes through `IconButton`, which requires `aria-label` at the type level. The remove X and toast dismiss are labeled. Signed values carry glyphs (`withGlyph`, `ChangeChip`), and the status pill carries text, which satisfies the CVD rule.

Issues:
- Heatmap tile `<g>` has click only, with no focus or keyboard path (see fix 2).
- `glow-selected` on `<tr>` probably doesn't paint (fix 6). The accent bar sits in a `relative` `<td>`, which is OK in modern browsers.
- Layout math at 1440x900: the header and main padding leave about 804px, and the center column content is about 960px (344+64+288+216 plus gutters). The positions panel sits below the fold and needs inner scroll. The spec accepts internal scroll, but the supporting-detail panels are hidden on first paint at the most common laptop height.
- `WarmingState` fakes a dashed midline by forcing a `bg-panel px-2` onto every child via `[&>*]:bg-panel` (`MainChart.tsx:130`). It is fragile, because adding a child, such as a button, inherits the background.

### Pillar 3: Color (3/4)

Class usage counts (non-test sources):
- Accent: `bg-accent` x3 (header brand dot `Header.tsx:91`, watchlist selected bar `WatchlistRow.tsx:113`, positions selected bar `PositionsTable.tsx:85`), plus the heatmap selected outline (`Heatmap.tsx:259`) and the `highlight-accent` glow. All fall under the spec's reserved list. No accent on buttons, links, rings or numbers.
- Primary: `text-primary` only on the `text` Button variant (Retry), `border-primary` on focused inputs, and the chart line and gradient via `CHART_INK.primary`. Matches the spec.
- Submit purple: a fill only, with white text (`Button.tsx`). No purple text or lines.
- Hardcoded colors outside `globals.css`: only `#ffffff` and `rgb(255 255 255 / 0.4)` in the heatmap SVG (`Heatmap.tsx`), both spec-declared.
- All tokens live in `@theme` in `globals.css`, and `glow-focus` and `flash` keyframes reuse the spec's rgb values.

Deviations:
- The main chart caption dot is `bg-up` regardless of connection state (`MainChart.tsx:289`). The spec reserves the up color for the "Live" status, so showing it while offline is a semantic misuse.
- 60/30/10 distribution was not verified visually (no screenshots). The token usage suggests it is correct.
- `text-ink-faint` is used only on placeholders (2 hits), as the spec allows.

### Pillar 4: Typography (4/4)

- Sizes: `text-xs` x18, `text-sm` x12, `text-xl` x8, `text-[28px]` x1 (header total only). That is exactly the four sizes in the contract. Heatmap SVG text uses `fontSize={12}`, which matches Label.
- Weights: `font-semibold` x19, with the default 400 elsewhere. No 500 or 700.
- Tabular numerals (`tabular-nums`) appear on the header stats, change chips, table cells and chart axes. Geist Sans and Mono are loaded through the `geist` package, not `next/font/google`. Tickers use `font-mono font-semibold`.
- Line heights are explicit and on the 4px grid, except `leading-[1.5]` for prose, which the spec specifies.
- Minor: the pill and chips use `text-xs` for state labels, which is within the spec.

### Pillar 5: Spacing (3/4)

Most-used spacing classes: `gap-2` x20, `px-3` x13, `px-4` x6, `py-2` x3, `p-4` x3, `gap-4` x3, `gap-3` x3, `p-6` x2. The scale is mostly 4/8/12/16/24/32. Arbitrary sizes (`h-[344px]`, `h-[288px]`, `max-h-[320px]`, `min-h-[216px]`, `w-[400px]`, `w-[120px]`) match the spec's fixed heights.

Deviations:
- `h-3.5` (14px) in 7 places (fix 5), which the spec checker explicitly told the builder to avoid.
- Off-scale values: `gap-1.5` (6px, `TradeBar.tsx:188`), `size-1.5` (6px dot, `MainChart.tsx:289`), `gap-0.5` (2px, `Header.tsx:88`), `h-5 w-20` skeletons are fine (20/80). `StatusDot` `min-w-[148px]` is arbitrary. The spec only asks for "fixed min-width sized for its longest label".
- The header wrap breakpoint (`md:`) differs from the spec's 768–1023px wrap range (fix 1).
- `px-1` inside the price and change cells (4px) pads inside the flash target. It is on-scale but not in the spec.
- The trade bar is a fixed `h-16` single row with no wrap. This is fine at the spec's tablet range but would clip below about 600px (not designed for).

### Pillar 6: Experience Design (3/4)

State coverage (non-test sources):
- Loading: skeletons for header stats, watchlist (10 rows), positions (3 rows), heatmap, P&L and main chart (300ms skeleton, then warming). Trade, Add and Reset use in-button spinners (`loading` plus `loadingLabel`), with `inFlight` refs preventing double submits.
- Empty: all six empty states from the contract are implemented (watchlist, positions, heatmap, P&L short history, main chart x3 reasons).
- Error: `Retry` actions on the portfolio, watchlist and history panels. Trade, add and remove errors render inline with `role="alert"`. The reset failure stays in the dialog.
- Partial: null price renders `—` and "Awaiting price". The heatmap lists awaiting tickers. The header total shows `—`.
- Destructive: only Reset has a confirmation, with initial focus on "Keep my account", Esc blocked while busy, and focus return. Trades don't confirm and there is no Enter-to-submit, as specified.
- Motion: reduced-motion overrides in `globals.css` keep the flash color and drop fades. Live regions are limited to the pill, toasts and alerts.
- Interaction: watchlist rows are `role="button"` with Enter/Space, and the positions ticker is a real button.

Deviations:
- Tablet header overflow (fix 1).
- Heatmap tiles not keyboard-operable (fix 2).
- Reconnect dimming covers `FlashPrice` only (fix 3).
- Button width shifts on the in-flight label (fix 7).
- Toasts: `role="status"` on every toast plus a fixed container. The max-3 and 4s auto-dismiss logic lives in `toastStore` and was not re-checked here.
- No visual verification of the flash restart, reconnect recovery or tablet layouts was possible without a running app.

---

## Registry Safety

Skipped. `components.json` does not exist and the UI-SPEC lists no third-party registries (shadcn not initialized).

---

## Files Audited

- `/Users/aaroncayabyab/github/finally/.planning/phases/02-trading-workstation-ui/02-UI-SPEC.md`
- `/Users/aaroncayabyab/github/finally/frontend/app/globals.css`, `app/layout.tsx`
- `/Users/aaroncayabyab/github/finally/frontend/features/Workstation.tsx`
- `/Users/aaroncayabyab/github/finally/frontend/features/header/Header.tsx`
- `/Users/aaroncayabyab/github/finally/frontend/features/watchlist/WatchlistPanel.tsx`, `WatchlistRow.tsx`, `AddTickerForm.tsx`
- `/Users/aaroncayabyab/github/finally/frontend/features/chart/MainChart.tsx`
- `/Users/aaroncayabyab/github/finally/frontend/features/trade/TradeBar.tsx`
- `/Users/aaroncayabyab/github/finally/frontend/features/heatmap/Heatmap.tsx`
- `/Users/aaroncayabyab/github/finally/frontend/features/pnl/PnlChart.tsx` (lines 150-253 plus grep)
- `/Users/aaroncayabyab/github/finally/frontend/features/positions/PositionsTable.tsx`
- `/Users/aaroncayabyab/github/finally/frontend/features/reset/ResetDialog.tsx`
- `/Users/aaroncayabyab/github/finally/frontend/components/` (Button, Input, Panel, Dialog, Toaster, StatusDot, ChangeChip, Skeleton, Sparkline)
- The 02-0x SUMMARY and PLAN files were not read line by line. The audit is against the UI-SPEC and the shipped code.
