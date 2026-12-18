# Lienzo

Real-time collaborative whiteboard. Work in progress; the full README arrives in phase 8.

## Development (current state)

```sh
npx pnpm@12.29.0 install
npx pnpm@12.29.0 setup:env        # creates .env with random local secrets
docker compose up -d --wait db    # PostgreSQL 16 with migrator and app roles
npx pnpm@12.29.0 --filter @lienzo/server migrate
npx pnpm@12.29.0 --filter @lienzo/server dev   # API and WebSocket on :3000
npx pnpm@12.29.0 --filter @lienzo/web dev      # web app on http://localhost:5173
npx pnpm@12.29.0 test             # unit and integration tests (throwaway database)
```

### End-to-end tests

Playwright drives two real browser contexts against the API, PostgreSQL and the Vite dev server. It
starts both servers itself (or reuses running ones). With Edge or Chrome installed no download is needed:

```sh
$env:PW_CHANNEL = 'msedge'   # or 'chrome'; omit it after `playwright install chromium`
npx pnpm@12.29.0 e2e
```

The suite covers real-time collaboration between two users, per-user undo, persistence after reload, a
read-only viewer, and a frame-time check with 2,000 objects (p95 under 20 ms while panning and zooming;
headless browsers cap frames at the display refresh rate, so the figure shows the budget holds, not the
renderer's raw ceiling). The e2e run is not part of the GitHub workflow yet. If port 3000 is taken, set `LIENZO_API_PORT` (for example `3100`) before running it.

Other e2e scenarios: presence and connection state, offline edits that merge after reconnecting, saving and
restoring versions, and SVG and PNG export.

### Production-like run, fuzzing and load

```sh
npx pnpm@12.29.0 --filter @lienzo/web build
$env:WEB_DIST = '../web/dist'   # the API server then serves the app with the strict CSP
npx pnpm@12.29.0 --filter @lienzo/server start
```

The fuzzers run with the normal tests; set `FUZZ_SEED` to replay a failure. The load test is separate:
`npx pnpm@12.29.0 --filter @lienzo/server load` (20 clients by default, `LOAD_CLIENTS` and
`LOAD_SECONDS` to change it) and writes `load-result.json`. See ADR-039 for what it does and does not
measure; reference runs with 20 clients gave p95 between 9 and 34 ms with every message delivered.

### Editor shortcuts

V select, H hand, R rectangle, O ellipse, A arrow, L line, T text, N sticky note, P freehand.
Ctrl+Z / Ctrl+Shift+Z undo and redo (your own changes only), Ctrl+D duplicate, Ctrl+G / Ctrl+Shift+G group
and ungroup, [ and ] change layer (with Shift: to back or front), arrows nudge, + - 0 zoom, ! fit to content,
Space+drag or middle button pans, Enter edits text, Delete removes.
