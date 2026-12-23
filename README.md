# Lienzo

A real-time collaborative whiteboard in the spirit of Figma and Miro, at small scale. Open one board in two
browsers and watch objects and cursors move live. Cut the connection, keep drawing, restore it, and nothing
is lost.

The interface is in Spanish; code, commits and documentation are in English.

## What it does

- **Editor:** rectangle, ellipse, line, arrow, text, sticky note and freehand tools; selection with a marquee,
  move, resize, rotate, group, duplicate, layers, zoom and pan, keyboard shortcuts. Per-user undo and redo:
  undoing never reverts what someone else did.
- **Collaboration:** live cursors and participant list, connection state, offline editing that merges on
  reconnect, roles (owner, editor, viewer) enforced on the server.
- **History:** named versions, automatic snapshots, restore with a way back, export to SVG and PNG.
- **Accounts and sharing:** registration and sign-in, revocable invitation links limited to editor or viewer,
  download and deletion of one's own data from **Tableros > Tu cuenta**.

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    UI[React UI] --> Editor[Canvas 2D editor<br/>scene, spatial index, undo]
    Editor <--> Doc[(Yjs document)]
    Doc <--> Sync[Sync provider<br/>reconnect, presence]
  end
  UI -- "HTTPS + cookies" --> API
  Sync -- "WebSocket, one-time ticket" --> RT
  subgraph Server[Node 22 + Fastify]
    API[REST API<br/>auth, boards, invites, versions]
    RT[Realtime hub<br/>sync, presence, limits]
    Static[Static web app<br/>strict CSP]
  end
  API --> PG[(PostgreSQL 16)]
  RT --> PG
  Shared[[packages/shared<br/>schemas, roles, wire protocol]] -.-> UI
  Shared -.-> Server
```

Three workspaces: `apps/web` (React and Vite, custom canvas editor), `apps/server` (Fastify, `ws`, Kysely),
`packages/shared` (zod schemas, authorization matrix and wire protocol used by both sides). Documents are
Yjs CRDTs relayed by the server and persisted in PostgreSQL as a compacted state plus appended updates.
Every decision is recorded in [`docs/DECISIONS.md`](docs/DECISIONS.md).

## Run it

You need Node 22 or newer, Docker, and pnpm 12 (`npx pnpm@12.29.0 ...` works without installing it).

```sh
pnpm install          # also creates .env with random local secrets
docker compose up     # database, migrations, then the app on http://localhost:3000
```

Open <http://localhost:3000>. To try it with content already on the board:

```sh
docker compose run --rm -e DEMO_SEED=yes app node dist/seed.mjs
```

It prints three demo accounts (owner, editor, viewer) and a shared password. Sign in with two of them in two
browsers. If port 3000 is taken, set `APP_PORT` (for example `APP_PORT=3300 docker compose up`).

Plain HTTP only works on `localhost`, because the session cookies are `Secure`. See
[`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) for running it for real.

## Develop

```sh
docker compose up -d --wait db            # only PostgreSQL
pnpm --filter @lienzo/server migrate
pnpm --filter @lienzo/server dev          # API and WebSocket on :3000
pnpm --filter @lienzo/web dev             # web app on http://localhost:5173
pnpm --filter @lienzo/server seed         # optional demo data
```

### Checks

```sh
pnpm ci:local        # lint, format, typecheck, all tests, dependency audit
pnpm e2e             # Playwright with two real browsers (see below)
pnpm --filter @lienzo/server load    # latency under 20 simultaneous editors
```

`pnpm test` runs unit and integration tests; the integration tests use a throwaway database on the running
PostgreSQL (no mocks). The fuzzers run with them; set `FUZZ_SEED` to replay a failure.

The e2e suite starts the servers itself. With Edge or Chrome installed no download is needed:

```sh
$env:PW_CHANNEL = 'msedge'      # or 'chrome'; unset it after `playwright install chromium`
$env:LIENZO_API_PORT = '3100'   # only if port 3000 is taken
$env:LIENZO_WEB_PORT = '5273'   # only if port 5173 is taken
pnpm e2e
```

It covers real-time collaboration and per-user undo, presence, offline merge, versions and export, the
production build under its content security policy, accessibility with axe, and a frame-time check with
2,000 objects. The e2e run is not part of the GitHub workflow yet.

### Editor shortcuts

V select, H hand, R rectangle, O ellipse, A arrow, L line, T text, N sticky note, P freehand.
Ctrl+Z / Ctrl+Shift+Z undo and redo (your own changes only), Ctrl+D duplicate, Ctrl+G / Ctrl+Shift+G group
and ungroup, `[` and `]` change layer (with Shift: to back or front), arrows nudge, `+` `-` `0` zoom,
`!` fit to content, Space and drag or the middle button pans, Enter edits text, Delete removes.

## Measured results

| What                                     | Result                                                              |
| ---------------------------------------- | ------------------------------------------------------------------- |
| Frame time, pan and zoom, 2,000 objects  | p95 about 17 ms (headless Edge, capped at the display refresh rate) |
| End-to-end edit latency, 20 editors      | p95 9 to 34 ms across runs, 100% of messages delivered              |
| 60 editors on one board (single process) | p95 about 570 ms: over budget, see the limitations                  |
| Tests                                    | 384 unit and integration, 9 end-to-end                              |

## Security

Threat model, control-to-test table and the full list of decisions live in `docs/`:
[`THREAT-MODEL.md`](docs/THREAT-MODEL.md), [`SECURITY-CONTROLS.md`](docs/SECURITY-CONTROLS.md),
[`DECISIONS.md`](docs/DECISIONS.md) and [`SECURITY.md`](SECURITY.md). Highlights: argon2id passwords,
rotating refresh tokens with reuse detection in HttpOnly cookies and nothing in web storage, CSRF checks,
server-side authorization on every request and WebSocket message, one-time WebSocket tickets, strict CSP
with Trusted Types, validated documents and presence, fuzzed HTTP and WebSocket surfaces, a least-privilege
database role and an unprivileged read-only container.

## Known limitations

Stated plainly; the full list with reasons is in [`docs/FINAL-REPORT.md`](docs/FINAL-REPORT.md).

- One server process: live documents are not shared across instances.
- Edits made offline are kept in memory and lost if the tab closes before reconnecting.
- Drawing needs a pointer; the rest of the interface works from the keyboard.
- The GitHub workflows have never run, and e2e tests are not wired into them.
- Verified in Chromium only.

## Documents

[`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) deployment guide · [`docs/PRIVACY-POLICY.md`](docs/PRIVACY-POLICY.md)
sample privacy policy · [`docs/DEMO-SCRIPT.md`](docs/DEMO-SCRIPT.md) script for a demo video ·
[`docs/FINAL-REPORT.md`](docs/FINAL-REPORT.md) final report.
