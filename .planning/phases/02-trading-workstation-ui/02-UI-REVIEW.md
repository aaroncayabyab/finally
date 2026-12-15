# Phase 02 — UI Review (re-audit after gap round 02-11..02-14)

**Audited:** 2026-12-15
**Baseline:** 02-UI-SPEC.md (approved, amended by 02-14)
**Screenshots:** not captured. No dev server answered on localhost:3000, 5173, 8080 or 8000. This is a code-only audit, and layout findings are inferences from the CSS.
**Interaction captures:** off (workflow.ui_interaction_capture is false). Interaction findings are code-derived.

---

## Pillar Scores

| Pillar | Score | Key Finding |
|--------|-------|-------------|
| 1. Copywriting | 3/4 | Contract strings are present. Load-error sentences still render as headings, and the chart caption says "Live" even when offline. |
| 2. Visuals | 3/4 | Focal order and icon labels are fine. Heatmap tiles are still mouse-only, and `glow-selected` on a `<tr>` is unlikely to paint. |
| 3. Color | 3/4 | Accent is confined to its reserved uses. The green "Live" dot ignores connection state. |
| 4. Typography | 4/4 | Four sizes only (xs, sm, xl, 28px), one weight class (`font-semibold`). |
| 5. Spacing | 3/4 | Seven 14px skeleton bars remain, plus 6px and 2px off-scale values. The header wraps at the wrong breakpoint. |
| 6. Experience Design | 3/4 | State coverage is strong and the gap round fixed the watchlist select and flash issues. Tablet header overflow, heatmap keyboard access and partial offline dimming remain. |

**Overall: 19/24**

---

## Gap-round check against the earlier review

Fixed or improved by 02-11..02-14:
- Watchlist rows are now a plain container with a real `<button aria-pressed>` for selection (`WatchlistRow.tsx`) and a sibling remove button, so keyboard and screen-reader use is sound.
- Removing a selected ticker hands the selection to the neighbouring row.
- The main-chart price is keyed by ticker, so switching selection no longer flashes.
- Header and `FlashPrice` leave their skeletons once the stream delivers any event, including an empty one.
- The P&L line-break rule is now age-aware, with isolated-point dots.
- The positions P&L is self-consistent with the browser derivation.

Still open, re-verified in the code (the earlier findings 1-9 were not touched by the gap round):

| Earlier finding | Status | Evidence |
|---|---|---|
| Header wraps at `md` instead of the spec's 768–1023px | OPEN | `Header.tsx:87` (`md:h-16 md:flex-nowrap`) |
| Heatmap tiles mouse-only | OPEN | `Heatmap.tsx:233-234` (`cursor: pointer`, `onClick`, no tabIndex, role or key handler) |
| Chart caption dot always green, "Live" always shown | OPEN | `MainChart.tsx:292-294` |
| Only `FlashPrice` dims offline | OPEN | `opacity-60` only at `FlashPrice.tsx:74` |
| Error sentences rendered as headings | OPEN | `heading={LOAD_ERROR}` in 4 panels (`PositionsTable.tsx:127`, `Heatmap.tsx:74`, `PnlChart.tsx:144`, `WatchlistPanel.tsx:100`) |
| `h-3.5` skeletons | OPEN | 8 hits: `PositionsTable.tsx:44-48`, `WatchlistPanel.tsx:40,44`, `FlashPrice.tsx:66` |
| `glow-selected` on `<tr>` | OPEN | `PositionsTable.tsx:80`, a box-shadow on a table row |
| Buy/Sell label width shift | OPEN | `TradeBar.tsx:165` ("Buying…") with no min-width |
| Positions skeleton has 5 cells for 6 columns | OPEN | `PositionsTable.tsx:44-48` |

---

## Top 3 Priority Fixes

1. **Header does not wrap at 768–1023px (WARNING, probable tablet layout break)** — `Header.tsx:87` flips to one row at `md` (768px). The brand, three stats (28px total, cash, P&L), the 148px status pill and Reset need about 900–950px, so the focal number is squeezed or clipped on tablets. Move the breakpoint to `lg:` (`lg:h-16 lg:flex-nowrap lg:py-0`, `lg:order-none lg:w-auto`) and check at 768px and 1024px.
2. **Heatmap tiles are not keyboard-operable (WARNING)** — `Heatmap.tsx:233`. Add `role="button"`, `tabIndex={0}`, an `aria-label` with ticker and signed %, `aria-pressed`, an Enter/Space handler and a focus ring.
3. **Offline state is only partly reflected (WARNING)** — the chart caption dot is always `bg-up` and always says "Live · since page load" (`MainChart.tsx:292`), and only `FlashPrice` dims. Drive the caption from `useConnStatus()` ("Paused" or "Reconnecting…", warn or down dot). Apply the 60% dim to change chips and sparklines too.

Further fixes:

4. Split load-error copy into a short heading and a Body sentence in `PanelState` callers (4 panels). Today the long sentence renders as a 20px bold block.
5. Replace `h-3.5` with `h-3` or `h-4` (8 places), and give the positions skeleton 6 cells.
6. Put `glow-selected` on the first `<td>` (or use inset shadows on cells) in `PositionsTable.tsx:80`.
7. Add a `min-w` to Buy and Sell so "Buying…" and "Selling…" do not shift the bar (`TradeBar.tsx`, `Button.tsx`).
8. Off-scale values: `gap-1.5` (`TradeBar.tsx:188`), `size-1.5` (`MainChart.tsx:292`), `gap-0.5` (`Header.tsx:88`). Use 8px or 4px values.
9. Record the decision on the optional "Delayed" stale-stream state (spec Open Decision 9). It is not implemented.

---

## Detailed Findings

### Pillar 1: Copywriting (3/4)
Contract strings are present, including "Keep my account", "Awaiting price", "Nothing to map yet", "Your watchlist is empty", the buy and sell in-flight labels, and `role="alert"` errors that show the server `detail` verbatim. There are no generic "Submit", "OK" or "Click Here" labels.

Deviations:
- The load-error sentence is passed as `heading` to `PanelState` in four panels, and the spec reserves Heading size for empty-state headings.
- `MainChart.tsx:294` shows "Live · since page load" unconditionally, which is untrue while the pill reads "Offline · retrying".
- "Delayed" has no copy, so a stale-but-connected stream has no distinct wording.

### Pillar 2: Visuals (3/4)
Positives: only the header total uses Display 28. Icon-only controls go through `IconButton`, which requires an `aria-label`. Signed values carry glyphs, and the status pill carries text, which covers color-blind users. The watchlist select button has a `focus-visible` glow.

Issues:
- Heatmap tiles have a click only, with no focus path.
- `glow-selected` on a `<tr>` probably does not paint. The accent bar and `bg-raised` still show.
- At 1440x900 the positions panel likely sits below the fold and scrolls internally. The spec allows this, but the detail panel is hidden on first paint (inferred, not seen).
- `WarmingState` fakes a dashed midline with `[&>*]:bg-panel` (`MainChart.tsx:~130`). Any added child inherits the background, so it is fragile.

### Pillar 3: Color (3/4)
- Accent (`bg-accent`) appears three times: the header brand dot, the watchlist selected bar and the positions selected bar. It also appears on the heatmap selection outline and the `highlight-accent` glow. All of these are on the spec's reserved list.
- `text-primary` is used only on the text Button variant, `border-primary` on focused inputs, and the chart ink. Purple is a fill only.
- The only hardcoded colors outside `globals.css` are `#ffffff` and `rgb(255 255 255 / 0.4)` in the heatmap SVG, both declared in the spec.
- Deviation: the green "Live" dot (`MainChart.tsx:292`) shows while offline, which misuses the up color. The 60/30/10 split could not be checked visually.

### Pillar 4: Typography (4/4)
`text-xs`, `text-sm`, `text-xl` and `text-[28px]` are the only sizes. `font-semibold` is the only weight class, and everything else is 400. `tabular-nums` is applied to every figure, and tickers use `font-mono font-semibold`. No stray sizes or weights were found.

### Pillar 5: Spacing (3/4)
The scale is mostly 4/8/12/16/24/32, and the fixed panel heights match the spec.

Deviations:
- `h-3.5` (14px) skeletons in 8 places, which the spec checker had already flagged.
- 6px and 2px values at `TradeBar.tsx:188`, `MainChart.tsx:292` and `Header.tsx:88`.
- The header wrap breakpoint (see fix 1).
- The trade bar is a fixed single row at `h-16`, so it will clip below about 600px. This is outside the designed range.

### Pillar 6: Experience Design (3/4)
State coverage is good:
- Loading: skeletons on every panel, in-button spinners, and `inFlight` guards against double submits.
- Empty: all six contract states.
- Error: Retry actions, and inline `role="alert"` errors.
- Partial: null prices show `—`, and the heatmap lists tickers awaiting a price.
- Destructive: the reset dialog is the only confirmation. It starts with focus on "Keep my account", blocks Esc while busy, and returns focus.
- Motion: reduced-motion overrides are in place.

Deviations:
- Tablet header overflow.
- Heatmap tiles are not operable by keyboard.
- Offline dimming covers only `FlashPrice`, so stale sparklines and chips look live.
- The Buy and Sell label width shifts while a trade is in flight.
- Flash restart, reconnect recovery and tablet layouts were not verified visually.

---

## Registry Safety
Skipped. `components.json` does not exist, and the spec lists no third-party registries.

## Files Audited
- `.planning/phases/02-trading-workstation-ui/02-UI-SPEC.md`, the prior `02-UI-REVIEW.md`, and the 02-11..02-14 SUMMARY files. The 02-01..02-10 SUMMARY and PLAN files were not read line by line.
- `frontend/features/header/Header.tsx`, `watchlist/WatchlistRow.tsx`, `watchlist/WatchlistPanel.tsx`, `chart/MainChart.tsx`, `trade/TradeBar.tsx`, `heatmap/Heatmap.tsx`, `pnl/PnlChart.tsx`, `positions/PositionsTable.tsx`
- `frontend/components/FlashPrice.tsx`, `frontend/app/globals.css`
