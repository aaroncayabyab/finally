# Frontend test IDs

Stable `data-testid` hooks for the Playwright suite in `test/`. Select with
`page.getByTestId("...")`. `<TICKER>` is the uppercase symbol, e.g. `AAPL`, `BRK.B`.

Text values are formatted for display: money as `$10,000.00`, signed money as
`+$25.00` / `−$25.00` (U+2212 minus), percents as `+1.32%` / `−0.40%`, prices as
`192.50` (no `$`). A missing value renders as `—`.

## Header

| Test ID | Element | Notes |
|---|---|---|
| `header` | Header bar | |
| `header-total-value` | Live total portfolio value | e.g. `$10,000.00`; updates every tick |
| `header-cash` | Cash balance | e.g. `$10,000.00` |
| `header-unrealized-pnl` | Unrealized P&L (and %) | |
| `connection-status` | Connection dot | `data-state` = `connected` \| `reconnecting` \| `disconnected` (green/yellow/red). Starts as `reconnecting` until the stream opens |
| `reset-button` | Opens the reset confirmation | |
| `reset-dialog` | Confirmation dialog (`role="alertdialog"`) | Only rendered while open |
| `reset-confirm` | "Reset account" button | Calls `POST /api/portfolio/reset`; dialog closes on success |
| `reset-cancel` | "Keep my data" button | Escape and backdrop click also cancel |
| `chat-toggle` | Shows/hides the chat panel | `aria-expanded` reflects state. Chat starts open |
| `load-error` | Banner shown if initial API loads fail | |

## Watchlist

| Test ID | Element | Notes |
|---|---|---|
| `watchlist` | Watchlist panel | |
| `watchlist-rows` | `<ul>` of rows | |
| `watchlist-row-<TICKER>` | One row | `data-selected="true"` on the ticker shown in the main chart. Clicking the row selects it |
| `watchlist-select-<TICKER>` | Ticker symbol button inside the row | |
| `price-<TICKER>` | Price cell | `data-flash` = `up` \| `down` \| `none`; class `flash-up`/`flash-down` is applied for ~550 ms only when the price differs from the previous value received |
| `change-<TICKER>` | Daily change % vs session reference price | |
| `sparkline` | Sparkline `<svg>` (one per row) | `data-points` = number of points (absent until 2+ points) |
| `watchlist-remove-<TICKER>` | Remove (×) button | Calls `DELETE /api/watchlist/<TICKER>` |
| `watchlist-add-form` | Add form | |
| `watchlist-add-input` | Ticker input | Auto-uppercased |
| `watchlist-add-button` | "Add" submit button | Disabled while empty. Also submits on Enter. Selects the new ticker on success |
| `watchlist-error` | Error text (client validation or API `detail`) | |

## Main chart

| Test ID | Element | Notes |
|---|---|---|
| `main-chart` | Main chart panel | |
| `main-chart-ticker` | Selected ticker symbol | Defaults to the first watchlist ticker |
| `main-chart-price` | Selected ticker's latest price | |

## Trade bar

| Test ID | Element | Notes |
|---|---|---|
| `trade-bar` | Trade form | |
| `trade-ticker` | Ticker input | Pre-filled with the selected ticker; selecting a ticker overwrites it |
| `trade-quantity` | Quantity input | Default `1` |
| `trade-buy` | Buy button | Enter in the form also buys |
| `trade-sell` | Sell button | |
| `trade-success` | Success line, e.g. `Bought 1 AAPL at 192.50` | |
| `trade-error` | Error line: client validation or the API's 4xx `detail`, e.g. `Insufficient cash` | |

## Portfolio

| Test ID | Element | Notes |
|---|---|---|
| `heatmap` | Heatmap panel | |
| `heatmap-empty` | Empty-state text when there are no positions | |
| `heatmap-tile-<TICKER>` | Treemap tile `<g>` | `data-pnl` = `up` \| `down` \| `flat`. Fill is green/red/slate |
| `pnl-chart` | P&L chart panel | |
| `pnl-chart-body` | Chart container | `data-points` = number of plotted points (history snapshots + 1 live point) |
| `positions` | Positions panel | |
| `positions-table` | `<table>` | |
| `positions-empty` | Empty-state text | |
| `position-row-<TICKER>` | Position row | Clicking selects the ticker |
| `position-qty-<TICKER>` | Quantity cell | e.g. `10`, `0.5` |
| `position-pnl-<TICKER>` | Unrealized P&L cell | |

## Chat

| Test ID | Element | Notes |
|---|---|---|
| `chat-panel` | Chat sidebar (`<aside>`) | Hidden (not removed) when collapsed |
| `chat-close` | Close (×) button | |
| `chat-messages` | Scrolling message list | |
| `chat-empty` | Prompt shown when there is no history | |
| `chat-message` | One message | `data-role` = `user` \| `assistant` |
| `chat-message-content` | Message text inside a `chat-message` | |
| `chat-actions` | List of action results under an assistant message | |
| `chat-action` | One action result | `data-kind` = `trade` \| `watchlist`; `data-status` = `executed` \| `failed`. Text e.g. `Bought 1 AAPL at 192.50`, `Sell 1 AAPL failed: Insufficient shares`, `Added PYPL to watchlist` |
| `chat-input` | Message textarea | Enter sends, Shift+Enter is a newline |
| `chat-send` | Send button | Disabled while empty or waiting |
| `chat-loading` | Typing indicator while waiting for the reply | |
| `chat-error` | Error from `POST /api/chat` (`detail`, e.g. the 503 no-key message) | The unsent text is restored to the input |

History loads from `GET /api/chat` on page load, so it survives a refresh. After a reset the chat reloads (empty).
