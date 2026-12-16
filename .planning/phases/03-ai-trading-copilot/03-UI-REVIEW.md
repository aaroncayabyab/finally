# Phase 03 — UI Review

**Audited:** 2026-12-15
**Baseline:** 03-UI-SPEC.md (approved design contract; inherits 02-UI-SPEC)
**Screenshots:** not captured (no dev server on localhost:3000, 5173, 8080 or 8000; code-only audit of `frontend/features/chat`, `frontend/lib/chat`, `frontend/hooks/useGlow.ts`, `frontend/lib/ui/highlightStore.ts`, `frontend/app/globals.css`, Header, Workstation, PositionsTable, Heatmap)
**Interaction captures:** off (workflow.ui_interaction_capture is false)

---

## Pillar Scores

| Pillar | Score | Key Finding |
|--------|-------|-------------|
| 1. Copywriting | 4/4 | Every string in the Copywriting Contract is present verbatim; server detail and error strings render unmodified |
| 2. Visuals | 3/4 | Structure matches the contract. Two likely defects need a browser: the composer textarea auto-grow undersizes by the 2px border, and the receipt phrase truncates the fill price first |
| 3. Color | 3/4 | No hardcoded colors in chat code and accent is limited to the reserved uses. The 503 placeholder is drawn at 40% opacity in `ink-faint`, so it is nearly unreadable |
| 4. Typography | 4/4 | Only `text-xs`/`text-sm` and `font-semibold` in chat; line heights match; no markdown or HTML rendering |
| 5. Spacing | 3/4 | Scale is respected. A few off-grid 2px nudges are spec-sanctioned or minor. The one-row header at 1024px looks at risk |
| 6. Experience Design | 3/4 | All states are covered, including reduced motion, focus handling, a double-send guard and hidden-panel toasts. The three-surface glow and the layout checks are unverified in a browser |

**Overall: 20/24**

---

## Top 3 Priority Fixes

1. **Header may overflow at 1024-1279px (WARNING, needs_human_review)** — From `lg` the header is one non-wrapping row. It holds the brand, three stats with a 28px total, the status pill, the chat toggle and "Reset account". My rough width estimate (about 1,050-1,100px with a 7-figure total) exceeds 1024px, so Reset could be clipped or the stats squeezed. This is the contract's own backstop, and it is unverified. Fix: open 1024x768 with a 7-figure total. If it overflows, move the one-row switch to `xl` or let the stats group wrap below `xl`.
2. **Composer textarea grows 2px short (WARNING)** — `Composer.tsx` sets `height = scrollHeight`, but the box is `border-box` with a 1px border. Any content taller than one line gets a constant internal scrollbar and clips 2px. Fix: add `el.offsetHeight - el.clientHeight` (the border) to the measured height, then clamp to 120px.
3. **Receipt truncation hides the fill price (WARNING, needs_human_review)** — The phrase is `truncate` in roughly 190px (360 panel, 16 padding each side, 24 avatar column, 26 receipt padding, 24 icon, 58 status word). "Bought 100 NVDA at $1,234.56" or any 4-digit quantity ellipsizes the price, which is the number that matters. The full phrase appears only in `title`, so touch users never see it. Fix: let the phrase wrap (`break-words`, no `truncate`), or drop the status word to line 2.

Further items (all WARNING unless stated): see findings below, including the 503 placeholder contrast, the unverified glow, and the missing 7-figure check.

---

## Detailed Findings

### Pillar 1: Copywriting (4/4)
- Checked against the Copywriting Contract: placeholder, unavailable placeholder, hint, counter, loading row ("FinAlly is thinking…"), empty heading and body (`MessageList.tsx` EMPTY_BODY), history error ("Couldn't load the conversation" / "Check that FinAlly is running, then retry." / Retry), 503 heading and body (`UNAVAILABLE_HEADING`, `UNAVAILABLE_BODY`), "Send" with `aria-label="Send message"`, toggle, collapse, expand and close labels, and "FinAlly is replying". All match.
- Receipt phrases in `Receipt.tsx` `phraseParts` follow the contract: Bought/Buy, Sold/Sell, Added/Add, Removed/Remove, "at $price" only when executed with a non-null price, and a null quantity goes through `formatQty`. Server `error` text is shown verbatim.
- Tone: sentence case, no exclamation marks. No generic "Submit" or "OK" labels in the chat.
- Observation (not scored): the "Send" and "Retry" single-word labels were flagged non-blocking by the checker and are consistent with the contract.

### Pillar 2: Visuals (3/4)
- Focal point and hierarchy are sound. The panel has a 40px header with the accent Sparkles mark, a scrolling log, a pinned composer and a 96px Send. The user bubble uses `bg-raised` with a `rounded-br-sm` corner, and assistant text sits on the panel with a 16px mark column. This matches the contract.
- Icon-only controls (collapse, expand, close, toggle) all carry `aria-label`s, and the toggle also has a `title`.
- **WARNING** `Composer.tsx` auto-grow: `el.style.height = scrollHeight` under `box-sizing: border-box` leaves the content box 2px short. Multi-line drafts will show a vertical scrollbar immediately, not only past 120px. Needs a browser check.
- **WARNING** `Receipt.tsx:79` (`truncate` on the phrase with the price last) clips the most important value first on long quantities. `title` is the only recovery path.
- **WARNING** The accent glow overlay uses a 1px inset on the heatmap tile (spec). The selected outline sits at inset 1px as well, so a selected, glowing tile stacks two accent strokes. This is acceptable for 1.5s, but it was not seen rendered.
- needs_human_review: the glow animating on the watchlist row, position row cells and heatmap tile; truncation and spacing in the panel; the drawer's scrim and slide-in. The mechanics are sound in code. `useGlow` removes and re-adds the class after a reflow, mid-glow mounts use a negative `animation-delay`, and `globals.css` defines the keyframes and static reduced-motion variants (`highlight-accent`, `-fill`, `-svg`). The `-fill` utility is applied to each `<td>` via `rowCells` targets, which avoids the `<tr>` box-shadow problem.

### Pillar 3: Color (3/4)
- Hardcoded colors: none in `features/chat` (grep for hex and `rgb(` returned nothing). The only raw values are in `globals.css` keyframes (`rgb(236 173 10 / ...)`), which are the accent token's value repeated and acceptable for keyframes.
- Accent use in chat: `AvatarMark` (Sparkles, `text-accent`) only, plus the glow utilities. The Send button uses the `submit` variant, the toggle icon is `ink-muted`, and receipts use up/down with Check/X icons and status words, never color alone. This conforms.
- **WARNING** `Composer.tsx` textarea: `disabled:opacity-40` combined with `placeholder:text-ink-faint` (#6e7681 on #21262d is already about 3:1) makes "Chat needs an OpenAI API key" close to invisible in the 503 state. The notice bar or empty-state copy compensates, but the placeholder is the contract's inline explanation of why the field is dead. Fix: keep the placeholder at `ink-muted` and no opacity when disabled, or drop the opacity to 60%.
- 60/30/10: bg/panel/raised distribution is as contracted. Accent stays in the 10% reserved list.

### Pillar 4: Typography (4/4)
- Distribution in chat files: `text-sm` x5, `text-xs` x5, `font-semibold` x2 (receipt tickers, panel title via Panel). No other sizes or weights. Heading 20px only appears through `PanelState`.
- Line heights: message text `leading-[1.5]` (21px), receipts and textarea `leading-5`, labels `leading-4`. All match the contract.
- Tickers in receipts use `font-mono font-semibold`, and numbers use `tabular-nums`. Message text is plain text with `whitespace-pre-wrap` and `[overflow-wrap:anywhere]`, and there is no `dangerouslySetInnerHTML`.

### Pillar 5: Spacing (3/4)
- Chat spacing classes: `gap-2` x10, `gap-1` x6, `px-3` x4, `py-2` x4, `p-4` x2, `gap-4` x1. All on the 4px scale, with the 12px dense exception. Arbitrary values are limited to `[360px]` and `[120px]`, which are spec fixed sizes.
- Off-grid 2px values: the avatar `pt-0.5` (spec-sanctioned optical nudge) and the `mt-0.5` on the KeyRound icon in `ChatPanel.tsx` `UnavailableBar`, which the spec does not list. This is minor.
- Skeleton heights are 16px (`h-4`) and 36px (`h-9`), with no 14px bars, so the Phase 2 defect is not repeated.
- **WARNING (needs_human_review)** Header at 1024-1279px: the wrap moved to `lg` (`lg:h-16 lg:flex-nowrap`) as required, and below 1024px the two-row layout keeps Reset on row 1. The single row at 1024 has no `shrink` relief on the right-hand group, and the 28px total uses `whitespace-nowrap`. See Top Fix 1.
- needs_human_review: no clipping of 7-figure values at 1280x720 with the chat expanded (center column about 552px).

### Pillar 6: Experience Design (3/4)
State coverage, all present in code:
- Loading: history skeleton (`HistorySkeleton`), `chat-loading` row with a spinner (`motion-reduce:animate-none`), a rail spinner with `role="status"`, and a toggle spinner with "(replying)" in its name.
- Error: history error `PanelState` with Retry; failed bubble with a `role="alert"` message and a conditional Retry that is disabled while pending; a 503 empty-state variant and a pinned compact bar.
- Empty: `chat-empty` panel state with the accent mark.
- Disabled: Send is disabled on empty text, pending, history loading and unavailable. The textarea is disabled when unavailable, and Enter is guarded for IME composition and Shift.
- Keyboard and focus: the drawer is a native modal `<dialog>` (Esc via `onCancel`, scrim click, focus to the textarea on open and back to the toggle on close). The dock moves focus on expand and collapse.
- Hidden-panel feedback: toasts exist in `chatStore.ts` ("FinAlly replied", "FinAlly couldn't reply").
- Reduced motion: drawer-enter off, static glow variants, spinners stopped.
- **WARNING** The history-loading state disables Send but not the textarea (matches the spec), and the textarea never shows a busy state. There is no `aria-busy` on the log while pending. Minor.
- **WARNING** The three-surface glow has only jsdom evidence. Real-browser paint on `<td>` and SVG overlay, the mid-glow mount and reduced-motion variants are unverified.
- Destructive actions: none new. Reset now clears the chat per the contract.
- No registry audit (shadcn not initialized).

---

## needs_human_review (no browser available)

| Check | Status |
|-------|--------|
| Glow animates on watchlist row, position-row cells and heatmap tile after an AI buy | needs_human_review |
| Chat panel truncation and spacing (receipt phrase, failed line, long words) | needs_human_review (price truncation likely, see Top Fix 3) |
| No clipping of 7-figure values at 1280x720 with the chat expanded | needs_human_review |
| Header fits at 768px (row 1) | needs_human_review (code layout correct) |
| Header fits at 1024px (single row) | needs_human_review (at risk, see Top Fix 1) |
| Composer auto-grow without a stray scrollbar | needs_human_review (likely defect, see Top Fix 2) |

---

## Files Audited
- frontend/features/chat/ChatPanel.tsx, ChatMessage.tsx, Receipt.tsx, Composer.tsx, MessageList.tsx, ChatRail.tsx, ChatToggle.tsx, ChatDrawer.tsx, ChatDock.tsx, AvatarMark.tsx
- frontend/hooks/useGlow.ts, frontend/lib/ui/highlightStore.ts, frontend/lib/chat/chatStore.ts (toast paths only)
- frontend/app/globals.css (highlight and drawer keyframes, utilities, reduced motion)
- frontend/features/header/Header.tsx, frontend/features/Workstation.tsx
- frontend/features/positions/PositionsTable.tsx, frontend/features/heatmap/Heatmap.tsx, frontend/features/watchlist/WatchlistRow.tsx (glow wiring)
