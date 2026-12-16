# Phase 4: PLAN.md section 12 unit test audit (TEST-01, TEST-02)

- **Date:** 2026-12-16
- **HEAD audited:** `fff1621` (branch of plan 04-02, on top of `76ca31e`)
- **Scope:** every "Unit Tests" bullet of `planning/PLAN.md` section 12, plus the edge cases called out in `.planning/REQUIREMENTS.md` (TEST-01, TEST-02) and the 04-02 plan
- **Citation format:** `path::test_name` for pytest (function name, no class prefix) and `path::exact it() title` for Vitest. The citation check below confirms every cited file exists and contains the cited name.

Commands used to produce the counts in "Gate results":

```bash
cd backend && .venv/bin/python -m pytest -q tests && .venv/bin/ruff check app tests && .venv/bin/ruff format --check app tests
npm --prefix frontend test && npm --prefix frontend run lint && npm --prefix frontend run typecheck
python3 -c '...'   # citation check from the 04-02 plan, Task 3 <verify>
```

## Backend (TEST-01, pytest)

| PLAN.md section 12 item | Tests |
|---|---|
| Market data: simulator generates valid prices | `backend/tests/market/test_simulator.py::test_known_seed`, `backend/tests/market/test_simulator.py::test_prices_stay_positive_even_with_huge_volatility`, `backend/tests/market/test_simulator.py::test_unknown_ticker_params_are_deterministic_and_in_range`, `backend/tests/market/test_simulator.py::test_events_move_price_two_to_five_percent` |
| Market data: GBM math is correct | `backend/tests/market/test_simulator.py::test_log_return_statistics_match_gbm`, `backend/tests/market/test_simulator.py::test_sector_correlation`, `backend/tests/market/test_simulator.py::test_no_large_moves_without_events` |
| Market data: Massive API response parsing | `backend/tests/market/test_massive.py::test_pick_price_fallback_order`, `backend/tests/market/test_massive.py::test_parse_snapshot_reference_and_timestamp`, `backend/tests/market/test_massive.py::test_parse_grouped_daily_handles_empty_days`, `backend/tests/market/test_massive.py::test_snapshot_poll_writes_cache_and_skips_unknown` |
| Market data: both implementations conform to the abstract interface | `backend/tests/market/test_contract.py::test_prices_appear_change_set_and_disappear`, `backend/tests/market/test_contract.py::test_get_tickers_returns_a_copy`, `backend/tests/market/test_contract.py::test_stop_is_idempotent_and_leaves_no_task`, `backend/tests/market/test_contract.py::test_can_restart_after_stop` |
| Portfolio: trade execution logic | `backend/tests/services/test_trading.py::test_buy_debits_cash_and_opens_a_position`, `backend/tests/services/test_trading.py::test_buys_update_the_weighted_average_cost`, `backend/tests/services/test_trading.py::test_selling_the_whole_position_deletes_it`, `backend/tests/services/test_trading.py::test_fractional_buys_then_full_sell_leave_no_dust_position`, `backend/tests/services/test_trading.py::test_a_ticker_with_no_cached_price_is_rejected` |
| Portfolio: P&L calculations | `backend/tests/services/test_valuation.py::test_plan_example_is_reproduced_exactly`, `backend/tests/services/test_valuation.py::test_losses_are_negative`, `backend/tests/services/test_valuation.py::test_unpriced_position_is_null_and_totals_are_null`, `backend/tests/api/test_portfolio_read.py::test_multi_lot_pnl_matches_the_reported_average_cost` |
| Edge: selling more than owned | `backend/tests/services/test_trading.py::test_selling_more_than_held_is_rejected_and_changes_nothing`, `backend/tests/services/test_trading.py::test_selling_with_no_position_is_rejected_and_writes_no_row`, `backend/tests/api/test_trade_routes.py::test_insufficient_shares` |
| Edge: buying with insufficient cash | `backend/tests/services/test_trading.py::test_buy_one_cent_short_is_rejected_and_changes_nothing`, `backend/tests/services/test_trading.py::test_buy_with_exactly_all_cash_succeeds_and_leaves_zero`, `backend/tests/api/test_trade_routes.py::test_insufficient_cash` |
| Edge: selling at a loss | `backend/tests/services/test_trading.py::test_sell_at_a_loss_keeps_the_average_cost_and_credits_cash` |
| Overlapping trades (one transaction per trade, PLAN.md section 8) | `backend/tests/services/test_concurrency.py::test_overlapping_portfolio_buys_never_overdraw_cash`, `backend/tests/services/test_concurrency.py::test_concurrent_buys_compute_the_average_from_committed_state`, `backend/tests/services/test_concurrency.py::test_begin_immediate_alone_serializes_overlapping_buys`, `backend/tests/api/test_reset_history.py::test_a_trade_racing_a_reset_lands_entirely_before_or_after_it` |
| Snapshots: cleanup keeps the right rows for each age tier | `backend/tests/services/test_snapshot_math.py::test_rows_under_one_day_old_are_all_kept`, `backend/tests/services/test_snapshot_math.py::test_one_to_seven_days_keeps_last_row_per_ten_minute_slot`, `backend/tests/services/test_snapshot_math.py::test_seven_to_thirty_days_keeps_last_row_per_utc_hour`, `backend/tests/services/test_snapshot_math.py::test_over_thirty_days_keeps_last_row_per_utc_day`, `backend/tests/services/test_snapshot_math.py::test_slots_align_to_utc_clock_time`, `backend/tests/services/test_snapshot_service.py::test_cleanup_deletes_exactly_what_keep_ids_drops` |
| Snapshots: cleanup always keeps the first and latest, and changes nothing when run twice | `backend/tests/services/test_snapshot_math.py::test_cleanup_always_keeps_first_and_latest`, `backend/tests/services/test_snapshot_math.py::test_first_row_is_kept_even_when_not_last_in_its_slot`, `backend/tests/services/test_snapshot_math.py::test_cleanup_twice_changes_nothing`, `backend/tests/services/test_snapshot_service.py::test_a_second_cleanup_deletes_nothing` |
| Snapshots: history returns at most 500 points spaced by time, including the first and latest | `backend/tests/services/test_snapshot_math.py::test_downsample_default_limit_is_500`, `backend/tests/services/test_snapshot_math.py::test_downsample_spaces_points_by_time_not_by_row_count`, `backend/tests/services/test_snapshot_math.py::test_downsample_picks_the_row_nearest_each_target`, `backend/tests/api/test_reset_history.py::test_history_is_capped_at_500_points_spaced_by_time` |
| LLM: structured output parsing handles all valid schemas | `backend/tests/llm/test_schema.py::test_reply_schema_meets_openai_strict_rules`, `backend/tests/llm/test_schema.py::test_a_message_with_two_empty_lists_is_valid`, `backend/tests/llm/test_schema.py::test_parsed_actions_keep_the_model_order`, `backend/tests/llm/test_litellm_client.py::test_a_valid_reply_parses_to_llm_reply` |
| LLM: graceful handling of malformed responses | `backend/tests/llm/test_schema.py::test_a_missing_key_is_rejected`, `backend/tests/llm/test_schema.py::test_an_extra_key_is_rejected`, `backend/tests/llm/test_litellm_client.py::test_a_malformed_reply_raises_llm_failed`, `backend/tests/llm/test_litellm_client.py::test_parse_reply_turns_a_broken_response_into_llm_failed`, `backend/tests/api/test_chat_failures.py::test_a_failed_call_changes_nothing` |
| LLM: trade validation within the chat flow (watchlist before trades, independent trades, failures stored) | `backend/tests/api/test_chat_execution.py::test_results_list_watchlist_first_then_trades_in_reply_order`, `backend/tests/api/test_chat_execution.py::test_add_then_buy_in_one_reply_fills_at_the_new_price`, `backend/tests/api/test_chat_execution.py::test_a_failed_trade_does_not_stop_the_next`, `backend/tests/api/test_chat_execution.py::test_an_ai_buy_writes_what_a_manual_buy_writes`, `backend/tests/api/test_chat.py::test_sell_without_shares_is_a_failed_trade`, `backend/tests/api/test_chat.py::test_bad_actions_fail_alone_and_store_as_valid_json` |
| API routes: status codes | `backend/tests/api/test_trade_routes.py::test_malformed_trades_are_422`, `backend/tests/api/test_trade_routes.py::test_no_cached_price`, `backend/tests/api/test_watchlist.py::test_delete_twice_is_204_then_404`, `backend/tests/api/test_chat.py::test_unavailable_returns_503_and_stores_nothing`, `backend/tests/llm/test_litellm_client.py::test_a_real_timeout_is_a_504_and_stores_nothing`, `backend/tests/api/test_http_contract.py::test_health_is_ok` |
| API routes: response shapes | `backend/tests/api/test_trade_routes.py::test_buy_then_sell_return_the_trade_shape`, `backend/tests/api/test_portfolio_read.py::test_plan_example_over_http`, `backend/tests/api/test_watchlist.py::test_add_normalizes_returns_the_entry_and_appends`, `backend/tests/api/test_reset_history.py::test_reset_restores_the_seeded_account`, `backend/tests/api/test_chat.py::test_mock_buy_executes_stores_and_restores` |
| API routes: error handling (one `{"detail": "..."}` string format) | `backend/tests/api/test_http_contract.py::test_malformed_json_body`, `backend/tests/api/test_http_contract.py::test_several_errors_are_joined_in_field_order`, `backend/tests/api/test_http_contract.py::test_non_ascii_ticker_detail_is_a_string`, `backend/tests/api/test_http_contract.py::test_unexpected_error_is_a_generic_500`, `backend/tests/api/test_http_contract.py::test_unknown_api_path_is_json_404_for_every_method` |

## Frontend (TEST-02, Vitest and React Testing Library)

| PLAN.md section 12 item | Tests |
|---|---|
| Component rendering with mock data | `frontend/features/Workstation.test.tsx::renders watchlist rows in server order with live SSE prices`, `frontend/features/header/Header.test.tsx::values the account at live prices and updates in place on every tick`, `frontend/features/positions/PositionsTable.test.tsx::renders one position valued at its live price, titled with the count 1`, `frontend/features/heatmap/Heatmap.test.tsx::draws one tile per priced position, signed by its P&L`, `frontend/features/pnl/PnlChart.test.tsx::draws a 3-day, 500-point history without breaks`, `frontend/features/chart/MainChart.test.tsx::is ready with 2 points and labels the plot with the ticker and last price` |
| Price flash triggers only on a changed displayed price | `frontend/components/livePrice.test.tsx::flashes up on a higher displayed price, then down on a lower one`, `frontend/components/livePrice.test.tsx::does not flash when the displayed string is unchanged`, `frontend/components/livePrice.test.tsx::does not flash on first paint after the first event`, `frontend/components/livePrice.test.tsx::restarts the flash on every consecutive same-direction change`, `frontend/components/livePrice.test.tsx::removes the flash class on animationend`, `frontend/features/chart/MainChart.test.tsx::does not flash the price when switching tickers` |
| Watchlist add and remove | `frontend/features/watchlist/WatchlistPanel.test.tsx::posts once on a double click, shows Adding… and appends the new row last`, `frontend/features/watchlist/WatchlistPanel.test.tsx::rejects an invalid ticker client-side with an alert and sends nothing`, `frontend/features/watchlist/WatchlistPanel.test.tsx::deletes the ticker and drops the row after the refetch`, `frontend/features/watchlist/WatchlistPanel.test.tsx::counts a 404 from a concurrent removal as removed`, `frontend/lib/account/actions.test.ts::normalizes, posts and refetches the watchlist`, `frontend/lib/account/actions.test.ts::sends DELETE and refetches the watchlist` |
| Portfolio display calculations | `frontend/lib/portfolio/derive.test.ts::reproduces the PLAN.md example exactly`, `frontend/lib/portfolio/derive.test.ts::prefers the live SSE price over the API current_price`, `frontend/lib/portfolio/derive.test.ts::propagates an unpriced position as null and never counts it as $0 or at cost`, `frontend/lib/portfolio/derive.test.ts::reports losses as negative values`, `frontend/lib/portfolio/derive.test.ts::totals carry no float drift across many fractional positions`, `frontend/hooks/useLivePortfolio.test.tsx::follows marketStore price updates for held tickers` |
| Chat message rendering, receipts and loading state | `frontend/features/chat/ChatPanel.test.tsx::sends a typed message, renders the reply with its receipt and refetches the portfolio`, `frontend/features/chat/ChatPanel.test.tsx::renders the conversation oldest first with roles, avatar marks and timestamps`, `frontend/features/chat/ChatPanel.test.tsx::shows a pending message without a timestamp and the thinking row`, `frontend/features/chat/ChatPanel.test.tsx::shows three hidden skeleton message shapes inside the log while history loads`, `frontend/features/chat/Receipt.test.tsx::renders an executed trade with its hooks, phrase and status word`, `frontend/features/chat/Receipt.test.tsx::renders a failed watchlist change with its reason`, `frontend/features/chat/Receipt.test.tsx::lists every action, watchlist changes first, with no collapsing` |

## Edge rows

| Edge | Tests |
|---|---|
| Adjacency: a row on a slot boundary belongs to the slot that starts there | `backend/tests/services/test_snapshot_math.py::test_row_on_slot_boundary_belongs_to_slot_that_starts_there` |
| Adjacency: a row exactly one day old is in the 10-minute tier | `backend/tests/services/test_snapshot_math.py::test_row_exactly_one_day_old_is_in_ten_minute_tier`, `frontend/lib/portfolio/pnlSeries.test.ts::puts a point exactly one day old in the 10-minute tier, as backend keep_ids does` |
| Empty: cleanup on no rows keeps nothing | `backend/tests/services/test_snapshot_math.py::test_keep_ids_on_no_rows_keeps_nothing`, `backend/tests/services/test_snapshot_service.py::test_cleanup_on_an_empty_table_deletes_nothing` |
| Empty / single row: cleanup keeps a single row | `backend/tests/services/test_snapshot_math.py::test_keep_ids_keeps_a_single_row` |
| Empty: history on a fresh account | `backend/tests/api/test_reset_history.py::test_history_is_empty_on_a_fresh_account` |
| Single row: history after one trade | `backend/tests/api/test_reset_history.py::test_history_after_one_trade_has_one_point` |
| Ordering: equal timestamps in one slot keep the highest id | `backend/tests/services/test_snapshot_math.py::test_equal_timestamps_in_a_slot_keep_highest_id` |
| Ordering: downsampling identical timestamps gives first and latest | `backend/tests/services/test_snapshot_math.py::test_downsample_of_identical_timestamps_is_first_and_latest` |
| Ordering: a downsampling tie picks the earlier row | `backend/tests/services/test_snapshot_math.py::test_downsample_tie_between_two_rows_picks_the_earlier` |
| Ordering: chat history ordered by id within one second | `backend/tests/api/test_chat.py::test_history_is_ordered_by_id_within_one_second` |
| Idempotency: cleanup run twice changes nothing | `backend/tests/services/test_snapshot_math.py::test_cleanup_twice_changes_nothing` |
| History cap: at most 500 points spaced by time | `backend/tests/api/test_reset_history.py::test_history_is_capped_at_500_points_spaced_by_time` |
| Concurrency: overlapping trades | `backend/tests/services/test_concurrency.py::test_overlapping_portfolio_buys_never_overdraw_cash` |
| Concurrency: concurrent adds of one ticker | `backend/tests/api/test_watchlist.py::test_concurrent_adds_of_one_ticker_leave_one_row` |
| Concurrency: concurrent deletes | `backend/tests/api/test_watchlist.py::test_concurrent_deletes_return_one_204_and_one_404` |
| Concurrency: two chat sends at once | `backend/tests/api/test_chat_failures.py::test_two_concurrent_messages_give_one_200_and_one_409` |
| Idempotency: duplicate watchlist add (UI) | `frontend/features/watchlist/WatchlistPanel.test.tsx::notices a duplicate, sends nothing and highlights the existing row` |
| Idempotency: duplicate watchlist add (API) | `backend/tests/api/test_watchlist.py::test_adding_a_watched_ticker_is_a_no_op` |
| Flash: unchanged displayed string does not flash | `frontend/components/livePrice.test.tsx::does not flash when the displayed string is unchanged` |
| Double-send guard: trade bar ignores a selection while a trade is in flight | `frontend/features/trade/TradeBar.test.tsx::ignores a selection while a trade is in flight` |
| Double-send guard: trade bar sends one trade for two clicks | `frontend/features/trade/TradeBar.test.tsx::sends one trade for two clicks in the same frame, before React re-renders` |
| Double-send guard: chat panel | `frontend/features/chat/ChatPanel.test.tsx::disables Send for blank text and while a reply is pending, and never sends twice` |
| Double-send guard: chat store | `frontend/lib/chat/chatStore.test.ts::sends one POST and one pending message for two sends in the same tick` |
| Double-send guard: composer | `frontend/features/chat/Composer.test.tsx::sends exactly one POST for Enter followed by a click on Send in the same tick` |

## Gaps

None. Every PLAN.md section 12 unit bullet and every edge row above already had a named, passing test when this audit was written, so no tests were added in plan 04-02 (planning-time research reached the same result).

## Gate results

Run on 2026-12-16 at HEAD `fff1621`:

| Gate | Result |
|---|---|
| `pytest -q tests` (backend) | 506 passed, 0 failed |
| `ruff check app tests` | All checks passed |
| `ruff format --check app tests` | 80 files already formatted |
| `npm --prefix frontend test` (Vitest) | 37 files passed, 1 skipped; 583 tests passed, 1 skipped |
| `npm --prefix frontend run lint` | exit 0, no findings |
| `npm --prefix frontend run typecheck` | exit 0, no errors |

The one skipped Vitest file is `frontend/features/perf.spike.test.tsx`, skipped on purpose: it is gated by `FINALLY_PERF` (`describe.skipIf(!process.env.FINALLY_PERF)`) and is a manual performance spike, not a unit test.

Plan 04-05 appends the final full-gate results here.

## Final gate (TEST-04, plan 04-05)

- **Date:** 2026-12-16
- **HEAD:** `ef06360` (plan 04-05 Task 1 commit: packaging specs on top of `e097449`)
- **Where:** every command below ran from the repository root or `backend/`, with the sandbox disabled where it needs Docker or a local port (backend pytest's shutdown subprocess test, every Playwright run)

| Gate | Command | Result |
|---|---|---|
| Backend pytest, dev venv (Python 3.14.2) | `cd backend && .venv/bin/python -m pytest -q -rs tests` | 506 passed, 0 failed, no SKIPPED line |
| Backend pytest, Python 3.12.12 (the image's runtime) | `cd backend && UV_PROJECT_ENVIRONMENT=<tmp>/finally-py312 uv run --locked --python 3.12 python -m pytest -q tests` | 506 passed, 0 failed |
| Ruff lint | `.venv/bin/ruff check app tests` | ruff check clean ("All checks passed!") |
| Ruff format | `.venv/bin/ruff format --check app tests` | ruff format clean (80 files already formatted) |
| Frontend Vitest | `npm --prefix frontend test` | Test Files 37 passed, 1 skipped; Tests 583 passed, 1 skipped (the intentional `FINALLY_PERF` perf spike) |
| Frontend lint | `npm --prefix frontend run lint` | eslint clean (exit 0, no findings) |
| Frontend typecheck | `npm --prefix frontend run typecheck` | tsc clean (exit 0) |
| E2E typecheck | `npm --prefix test run typecheck` | tsc clean (exit 0) |
| Playwright `e2e` + `nokey` | `npm --prefix test test` | 33 passed (30 e2e + 3 nokey), 0 failed, 0 flaky |
| Playwright `packaging` | `npm --prefix test run test:packaging` | 8 passed, 0 failed (image 4, persistence 1, scripts 2, compose 1) |
| Leftover resources | `docker ps -a -q --filter name=finally-e2e`, `docker volume ls -q --filter name=finally-e2e`, `docker image ls -q finally:e2e-persist` | all empty; only the `finally:e2e` build image remains, by design |
| User data untouched | `docker volume inspect finally-data` | exists; the `finally` container, `finally-data` volume and `finally:latest` image were never named by any command |

Empty-suite edge (TEST-04): pytest exits 5, Vitest exits 1 and Playwright exits 1 when they collect no tests, so an emptied suite fails its gate rather than passing silently.

Still for a human at end of phase (no Windows host; the agent must not read `.env` or use the user's data): the Windows start/stop scripts, the start script and compose against the user's own `finally-data` account with the real model, and the visual polish of the packaged app.
