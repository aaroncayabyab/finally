# FinAlly E2E tests (Playwright)

End-to-end tests that run **from the host** against a running FinAlly app. They live in their own Node project so Playwright never ends up in the production image.

## Layout

- `api/` — API-level specs using Playwright's `request` fixture: PLAN.md §8 response shapes, status codes and the `{"detail": "..."}` error format; §6 SSE format; §9 mock chat.
- `e2e/` — browser specs for the PLAN.md §12 key scenarios: fresh start, watchlist add/remove, buy, sell, heatmap + P&L chart, mocked AI chat, reset, SSE resilience.
- `helpers.ts` — shared helpers and the `data-testid` map (from `frontend/TESTIDS.md`).

Every test resets the account with `POST /api/portfolio/reset` first, so tests do not depend on order. They share one account, so they run with `workers: 1`.

## One-time setup

```bash
cd test
npm install
npx playwright install chromium
```

## Run

1. Start a **throwaway** app container: no volume (the database dies with the container, so your real data is never touched), mock LLM, simulator:

   ```bash
   docker build -t finally .
   docker run --rm -d --name finally-e2e -p 127.0.0.1:8000:8000 -e LLM_MOCK=true finally
   ```

   Do not pass `-v finally-data:/app/db`, and do not set `MASSIVE_API_KEY`: the tests expect the simulator.

2. Run the tests:

   ```bash
   cd test
   npx playwright test            # everything
   npx playwright test api/       # API specs only
   npx playwright test e2e/chat   # one file
   npx playwright show-report     # HTML report of the last run
   ```

3. Stop the container: `docker stop finally-e2e`.

Against a different address: `BASE_URL=http://127.0.0.1:9000 npx playwright test`.

### Without Docker

```bash
cd frontend && npm run build && rm -rf ../backend/static && cp -r out ../backend/static
cd ../backend && LLM_MOCK=true FINALLY_DB_PATH="$(mktemp -d)/finally.db" \
  uv run uvicorn app.main:app --host 127.0.0.1 --port 8000 --workers 1
```

## Failures

Traces, screenshots and videos of failing tests are written to `test-results/`; open a trace with `npx playwright show-trace test-results/<test>/trace.zip`.
