---
phase: 02-trading-workstation-ui
plan: 02
subsystem: ui
tags: [tailwind, design-tokens, reduced-motion, intl, formatters, react, zustand, dialog, a11y, vitest]

requires:
  - phase: 02-trading-workstation-ui
    provides: "02-01: frontend scaffold, @theme color and radius tokens, formatPrice/DASH, ConnStatus, Vitest harness with dialog shims"
provides:
  - "app/globals.css: motion tokens, flash-up/flash-down, highlight-accent, dialog-enter, toast-enter, glow-selected, focus-glow, shimmer-fill, animate-pulse-soft, animate-shimmer, dialog scrim, prefers-reduced-motion overrides"
  - "lib/format.ts: signOf, directionGlyph, withGlyph, formatMoney, formatSignedMoney, formatSignedPct, formatQty, formatTime, formatAxisTime (plus formatPrice and DASH)"
  - "lib/cn.ts: cn() = twMerge(clsx())"
  - "components: Panel, PanelState, Button, IconButton, Input, Skeleton, Toaster, StatusDot (CONN_LABELS), Dialog"
  - "lib/ui/toastStore.ts: toastStore, pushToast, dismissToast, MAX_TOASTS, TOAST_MS, _resetToastsForTests"
affects: [02-05, 02-06, 02-07, 02-08, 02-09, 02-10, phase-03-chat]

actuals:
  tokens: 10812     # chars/4 over the 14 files changed
  tasks: 3
  commits: 5
plan_head_before: 4d4ba07f6aeafcc69c72c3b1f30cd1d5975381e5
plan_head_after: 82e88c33f792755e2bf6b2bfe247b7e2cbfc65c3

tech-stack:
  added: []
  patterns:
    - "Signed formatters format the absolute value, then take sign, glyph and color from the same display rounding (signOf)"
    - "Motion class names are Tailwind @utility rules; reduced-motion overrides are unlayered so they beat the utilities layer"
    - "Primitives accept ref as a normal prop (React 19), default buttons to type=button, and merge caller classes with cn()"
    - "Module-owned timers for UI side effects (toast auto-dismiss), never timers inside React render or effects"

key-files:
  created:
    - frontend/lib/cn.ts
    - frontend/lib/format.test.ts
    - frontend/components/Panel.tsx
    - frontend/components/Button.tsx
    - frontend/components/Input.tsx
    - frontend/components/Skeleton.tsx
    - frontend/components/primitives.test.tsx
    - frontend/lib/ui/toastStore.ts
    - frontend/components/Toaster.tsx
    - frontend/components/StatusDot.tsx
    - frontend/components/Dialog.tsx
    - frontend/components/feedback.test.tsx
  modified:
    - frontend/app/globals.css
    - frontend/lib/format.ts

key-decisions:
  - "Flash, highlight, dialog and toast keyframes sit outside @theme so they are always emitted; pulse-soft and shimmer use @theme --animate-* tokens"
  - "Motion and glow tokens are plain :root custom properties (--motion-*, --glow-*) so they exist even when no utility references them"
  - "Skeleton uses a shimmer-fill utility (raised fill plus gradient band) with animate-shimmer; under reduced motion the band is static"
  - "Dialog also handles an unrequested native close (browsers can force-close after repeated Esc): it reopens while busy and calls onClose otherwise"
  - "formatMoney writes a negative amount with U+2212 for consistency, and the time formatters also return the em dash for missing input"

patterns-established:
  - "Test reset for toasts: _resetToastsForTests() in beforeEach"
  - "Panel title labels its section; PanelState is never a live region"

requirements-completed: [UI-01, UI-02, UI-07, UI-09]

coverage:
  - id: D1
    description: "Shared formatters: signed money and percent ordering, U+2212, no signed zero, sign from the displayed rounding, $1 and 24 h thresholds, quantity trimming, em dash for missing input"
    requirement: UI-02
    verification:
      - kind: unit
        ref: "frontend/lib/format.test.ts (28 tests)"
        status: pass
    human_judgment: false
  - id: D2
    description: "Theme, motion and glow tokens plus flash, highlight, dialog and toast classes compile under Tailwind 4 with the UI-SPEC values"
    requirement: UI-01
    verification:
      - kind: other
        ref: "@tailwindcss/node compile of app/globals.css: every motion class, keyframe, glow and token present in the output"
        status: pass
      - kind: other
        ref: "grep acceptance gates on frontend/app/globals.css (prefers-reduced-motion, flash-up, steps(1, #753991)"
        status: pass
    human_judgment: false
  - id: D3
    description: "Reduced-motion behavior: 0 ms transitions, no dialog scale, static pulse and shimmer, static 1500 ms highlight, 500 ms full-strength flash with no fade"
    requirement: UI-09
    verification:
      - kind: other
        ref: "Compiled CSS inspected: the @media (prefers-reduced-motion: reduce) block carries each override with steps(1, end)"
        status: pass
    human_judgment: true
    rationale: "jsdom cannot evaluate media queries, so the rendered motion under the OS setting is checked by the end-of-phase human check in plan 02-10"
  - id: D4
    description: "Primitives (Panel, PanelState, Button, IconButton, Input, Skeleton) with their fills, loading state and accessible attributes"
    requirement: UI-07
    verification:
      - kind: unit
        ref: "frontend/components/primitives.test.tsx (14 tests)"
        status: pass
    human_judgment: false
  - id: D5
    description: "Feedback components: bounded self-dismissing toasts, the labelled connection pill and the native dialog with focus handling and busy Esc guard"
    requirement: UI-07
    verification:
      - kind: unit
        ref: "frontend/components/feedback.test.tsx (13 tests)"
        status: pass
    human_judgment: false
  - id: D6
    description: "Visual look of the primitives in the dark fintech style (spacing, contrast, glows)"
    requirement: UI-01
    verification: []
    human_judgment: true
    rationale: "Visual quality needs a human; no panel renders these primitives on the page until plan 02-05"

duration: 7min
completed: 2026-12-15
status: complete
---

# Phase 2 Plan 02: Visual system, formatters and feedback primitives Summary

**The Tailwind 4 theme now has the UI-SPEC motion tokens, flash and glow classes and a reduced-motion block. One set of `Intl` formatters takes the sign, glyph and color of a value from its displayed rounding. Nine hand-built components are in place: Panel, PanelState, Button, IconButton, Input, Skeleton, Toaster, StatusDot and Dialog, plus a bounded toast queue.**

## Performance

- **Duration:** 7 min
- **Started:** 2026-12-15T19:47:23Z
- **Completed:** 2026-12-15T19:54:13Z
- **Tasks:** 3
- **Files modified:** 14 (12 created, 2 modified)

## Accomplishments

- **Formatters (`lib/format.ts`):**
  - Signed values put their parts in one order: sign, then currency symbol, then digits (`+$25.00`, `−$12.40`, `+1.32%`). Minus is the U+2212 escape.
  - `signOf` rounds to the displayed decimals, so `0.004` and `-0.004` both show `0.00%` with no sign or glyph, `0.006` shows `+0.01%` (up), and `-0.006` shows `−0.01%` (down).
  - Every formatter returns `—` for `null`, `undefined`, `NaN` and `±Infinity`.
  - Thresholds: `formatPrice(0.99)` is `$0.9900` and `formatPrice(1)` is `$1.00`. The axis switches from `HH:mm` to `MMM d` at exactly 24 h.
- **Theme (`app/globals.css`):**
  - The motion tokens are 150, 200, 500 and 1500 ms.
  - `flash-up` and `flash-down` are plain class names, as the test hooks expect.
  - Also added: `highlight-accent`, `dialog-enter`, `toast-enter`, `glow-selected`, `focus-glow` (used with `focus-visible:`), `animate-pulse-soft` (2 s), `animate-shimmer` (1.6 s) and the dialog scrim (`rgb(1 4 9 / 0.7)` with a 4 px blur).
  - The reduced-motion block holds the flash at full color for 500 ms and the highlight for 1500 ms using `steps(1, end)`, stops pulse and shimmer, and sets every transition to 0 ms.
  - A Tailwind compile of the file confirmed that every class and keyframe is emitted.
- **Primitives:**
  - Button variants: buy, sell, submit (white on `#753991`, hover `#8443a3`), destructive, ghost and text.
  - Buttons default to `type="button"`. While loading, a Button is disabled, sets `aria-busy`, shows a spinner and switches to its progressive label.
  - IconButton requires an `aria-label` and grows to 44 px under `pointer-coarse:`.
  - Input sets `aria-invalid` and the down border when invalid.
  - Panel labels its `section` by the title and shows the count as a bare number.
  - PanelState shows the empty and error states with an optional Retry text button. It is not a live region.
  - Skeleton is `aria-hidden`.
- **Feedback components:**
  - The toast queue keeps at most 3 toasts (a 4th drops the oldest). Each dismisses itself after 4 s, and every dismissal clears its timer.
  - Toaster renders each toast with `role="status"`, `line-clamp-2` and the full text in `title`.
  - StatusDot always shows a text label, in a polite live region with a fixed min-width.
  - Dialog uses the native `<dialog>` with `showModal()`. It focuses the caller's initial element, returns focus to the opener explicitly, and ignores Esc while busy.
- **Tests:** the suite is 91 tests in 7 files, all green. 55 of them are new: 28 for formatters, 14 for primitives and 13 for feedback components. ESLint (React Compiler rules) and `tsc --noEmit` are clean.

## Task Commits

1. **Task 1: theme, motion tokens and formatters (TDD)**
   - RED: `0ef48d2` (test)
   - GREEN: `cd6707d` (feat)
2. **Task 2: Panel, PanelState, Button, IconButton, Input, Skeleton**: `56ac25a` (feat)
3. **Task 3: toasts, StatusDot, Dialog (TDD)**
   - RED: `cfcb363` (test)
   - GREEN: `82e88c3` (feat)

**Plan metadata:** recorded in the docs commit that adds this SUMMARY

## TDD Notes

- **Task 1 RED:** I ran `format.test.ts` against loadable stubs (exports returning `""` and `"flat"`, and a join-only `cn`), which were never committed. 24 of 28 tests failed on value assertions. Target: `formatSignedPct > decides the sign from the same rounding as the digits` (expected `+0.01%`, got `""`). The classifier returned `RED_EVIDENCE_OK`. Semantic assessment: the target ran and failed on its planned assertion, with no load, syntax or fixture fault. The 4 tests that passed early do not depend on the new code: `formatPrice` already existed, and a flat stub already satisfies the missing-value `signOf` case.
- **Task 3 RED:** I ran `feedback.test.tsx` against loadable stubs (`MAX_TOASTS = 0`, components returning `null`). 12 of 13 tests failed on assertions. In the full-file TAP report, Vitest printed testing-library DOM dumps without indentation, and the classifier rejected it as malformed TAP. I re-ran the planned target alone (`-t "keeps at most three toasts"`) and got `RED_EVIDENCE_OK` (expected `3`, got `0`).
- **GREEN:** 28/28 and 13/13 passed. No REFACTOR commit was needed.

## Files Created/Modified

- `frontend/app/globals.css`: theme, motion and glow tokens, keyframes, utilities, scrim, reduced-motion block
- `frontend/lib/format.ts`, `frontend/lib/cn.ts`: shared formatters and the class merge helper
- `frontend/components/{Panel,Button,Input,Skeleton}.tsx`: layout and control primitives
- `frontend/lib/ui/toastStore.ts`, `frontend/components/{Toaster,StatusDot,Dialog}.tsx`: feedback components
- Tests: `frontend/lib/format.test.ts`, `frontend/components/primitives.test.tsx`, `frontend/components/feedback.test.tsx`

## Decisions Made

See `key-decisions` in the frontmatter. In short:
- Keyframes whose classes must always exist live outside `@theme`.
- Motion and glow tokens are plain `:root` properties.
- Skeleton uses a `shimmer-fill` utility.
- Dialog re-syncs with `open` after a close it did not request.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing critical] Dialog handles a close it did not request**
- **Found during:** Task 3
- **Issue:** Current browsers can force-close a modal dialog after repeated Esc even when `cancel` is prevented. The element would then be closed while `open` is still true, or closed mid-request.
- **Fix:** An `onClose` handler is a no-op when `open` is false (our own close). Otherwise it reopens the dialog while busy, or calls `onClose()`.
- **Files modified:** `frontend/components/Dialog.tsx`
- **Verification:** The Dialog tests pass. Our own close through the `open` prop does not call `onClose` (asserted).
- **Committed in:** `82e88c3`

**2. [Minor, structural] Some keyframes outside `@theme`; motion tokens in `:root`**
- **Found during:** Task 1
- **Issue:** The plan asked for `@keyframes` inside `@theme`. Tailwind emits those only when an `--animate-*` utility uses them, but the flash, highlight, dialog and toast keyframes are referenced from `@utility` rules and the reduced-motion block.
- **Fix:** `pulse-soft` and `shimmer` stay in `@theme` as `--animate-*` tokens. The other keyframes and the `--motion-*`/`--glow-*` tokens are always emitted. The class names and values are unchanged.
- **Files modified:** `frontend/app/globals.css`
- **Verification:** The Tailwind compile output contains every class and keyframe.
- **Committed in:** `cd6707d`

---

**Total deviations:** 2. One is a Rule 2 addition; the other is a minor structural choice with no change to the contract.
**Impact on plan:** None on the exported contract. Every interface name in the plan exists with the planned signature. The time formatters also accept `null` and `undefined`, which broadens their input without changing their output for numbers.

## Issues Encountered

- Vitest's `tap-flat` reporter prints testing-library DOM dumps without indentation, which makes the TAP invalid. RED evidence for component tests therefore needs a target-only run (or assertions that do not dump the DOM).

## Known Stubs

None.

## Threat Flags

None. The register mitigations are in place:
- T-02-09: toasts and PanelState render text only, and a grep finds no raw-HTML props.
- T-02-10: at most 3 toasts, with timers cleared on dismissal and on overflow (tested).
- T-02-11: StatusDot always shows a text label (tested).
- T-02-SC: no packages were installed.

## User Setup Required

None. No external service configuration is required.

## Next Phase Readiness

- Plans 02-05 to 02-10 can import every name in this plan's interfaces block.
- Plan 02-05 must put `<Toaster />` inside a `relative` wrapper in the center column.
- Use `focus-visible:focus-glow` for custom focusable elements.

---
*Phase: 02-trading-workstation-ui*
*Completed: 2026-12-15*

## Self-Check: PASSED

All 14 plan files exist; commits 0ef48d2, cd6707d, 56ac25a, cfcb363, 82e88c3 and 0ab7070 are ancestors of HEAD; the working tree is clean.
