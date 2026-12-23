# Architecture decision records

Short ADRs: context, decision, consequences. New dependencies get an entry when introduced.

## ADR-001 pnpm workspaces monorepo

Context: client and server share zod schemas and types. Decision: `apps/web`, `apps/server`,
`packages/shared`. Consequence: one lockfile, one CI; shared code is consumed as TypeScript source.

## ADR-002 Strict TypeScript, no `any`

Decision: `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`; ESLint
`strictTypeChecked` with `no-explicit-any`. TypeScript is pinned to 5.9.3 because the
typescript-eslint toolchain targets 5.x; revisit when it supports 7.x.

## ADR-003 Fastify + `ws`

Decision: own WebSocket server sharing the HTTP port via `upgrade`. Reason: full control of Origin
and ticket checks and of message limits, which socket.io would abstract away.

## ADR-004 Yjs for synchronisation

Decision: Yjs CRDT with persisted updates in PostgreSQL. Reason: offline edits merge without
custom conflict logic and undo/redo per user comes with `UndoManager`.

## ADR-005 Kysely for data access

Decision: Kysely with explicit, parameterised SQL and plain SQL migrations. Reason: simple to audit
and defend; no hidden query generation.

## ADR-006 Canvas 2D with rbush

Decision: custom renderer and spatial index for hit-testing. Fallback: Konva, proposed via ADR if the
2,000-object / 60 fps budget cannot be met.

## ADR-007 argon2id

Decision: `argon2` package, argon2id, 19 MiB memory, 2 iterations, parallelism 1 (OWASP minimum).
Consequence: native addon; the image must be built with matching libc.

## ADR-008 Sessions

Decision: short-lived access token plus opaque rotating refresh token (hashed in DB, reuse
revokes the family), in `HttpOnly; Secure; SameSite=Strict` cookies. Nothing in `localStorage`.

## ADR-009 WebSocket ticket

Decision: single-use, 30 s, 256-bit ticket (hashed in DB) obtained over authenticated HTTPS.
Tokens never appear in URLs.

## ADR-010 Database roles

Decision: `lienzo_migrator` owns the schema; `lienzo_app` has DML only, via default privileges.
Implemented in `infra/postgres/init/01-roles.sh`.

## ADR-011 Rate limiting in PostgreSQL

Decision: attempt counters stored in the database, per IP and per account, with progressive lockout.
Reason: survives restarts, no extra service.

## ADR-012 Local CI and tooling

Decision: `pnpm ci:local` runs the same steps as the workflow because `act` is not installed and
global installs are out of bounds. Node 22 is the target in CI and Docker; local Node >= 22 works.
pnpm is run through `npx pnpm@12.29.0` where it is not installed.

## ADR-013 Phase 0 dependencies

All MIT-licensed, exact versions, lockfile committed: `typescript`, `eslint`, `@eslint/js`,
`typescript-eslint`, `prettier`, `husky`, `lint-staged`, `vitest`, `@types/node`, `zod`.
Secret scanning uses the `gitleaks` container image, pinned by tag.

## ADR-014 Phase 1 dependencies

All MIT, exact versions, lockfile committed. `fastify` (HTTP server, built-in pino logging with
redaction), `@fastify/cookie` (cookie parsing/serialisation), `kysely` + `pg` (parameterised SQL,
ADR-005), `argon2` (ADR-007), `jose` (JWT signing and verification; chosen over hand-written HMAC
code so algorithm confusion and claim checks are handled by a maintained library), `pino` (logging),
`tsx` (dev runner). `kysely` is pinned to 0.29.9 rather than 0.29.10: the newest release was less
than a day old and pnpm's release-age policy is left on. `argon2` and `esbuild` are the only
packages allowed to run install scripts (`allowBuilds` in `pnpm-workspace.yaml`).

## ADR-015 Refresh rotation: strict reuse detection

Decision: presenting an already-rotated refresh token revokes its whole family, with no grace window.
Consequence: two browser tabs refreshing at the same instant can log the user out. The web client
must serialise refreshes (one in-flight refresh, shared by all callers). Tokens also carry an absolute
30-day family lifetime so a stolen session cannot be renewed forever.

## ADR-016 Access token is stateless

Decision: the 10-minute access JWT is verified by signature and claims only, with no database lookup.
Consequence: protected REST routes additionally check that the account still exists (one primary-key lookup), so deleting an account takes effect at once. A revoked refresh family can still use its access token for up to 10 minutes on REST. Real-time connections (phase 3) re-check membership against the database periodically, which is where revocation must be fast.

## ADR-017 Registration reveals whether an email exists

Decision: duplicate registration answers a generic 409 and costs the same as a success (the password
is hashed first), but the 409 still tells the caller the address is taken. Without email verification
this cannot be hidden. It is bounded by per-IP and per-address registration limits. Login, which is
the high-value oracle, is fully uniform in status, body and timing.

## ADR-018 Board authorization

Decision: one table (`packages/shared/src/authz.ts`) maps role to allowed actions, and every board
route goes through `authorize()` in `apps/server/src/boards/access.ts`, which reads membership from
the database on each request. Non-members and malformed ids both get an identical 404, so board ids
cannot be probed; members lacking the permission get 403. Board ids are random UUIDs, but the
membership check is what protects them. The shared table is also used by the UI to hide controls, never
to grant access.

## ADR-019 One owner, fixed at creation

Decision: a board has exactly one owner, enforced by a partial unique index, and ownership is never
transferred or granted through invites or role updates. Reason: removes a whole class of privilege
escalation and last-owner edge cases. Consequence: owners who want to leave must delete the board.

## ADR-020 Invitations

Decision: invite links carry a 256-bit random token stored as SHA-256, with role (editor or viewer
only), expiry (1 h to 30 days), revocation, and a cap of 20 active invites per board. Links are
multi-use until they expire or are revoked. Redeeming never changes the role of an existing member.
Failed redemptions count against a per-IP progressive lock.

## ADR-021 Audit retention and erasure

Decision: deleting an account removes the user, their boards, memberships and sessions. The audit log is
append-only for the application role, so rows keep the opaque user id and IP for security purposes;
the privacy policy (phase 8) will state this and a retention period.

## ADR-022 Phase 3 dependencies

All MIT, exact versions, lockfile committed. `yjs` (CRDT), `lib0` (the encoding primitives Yjs itself
uses, declared directly because the wire format helpers import it), `ws` and `@types/ws` (WebSocket
server, ADR-003). `ws` 8.23.3 was published the day before it was added; it passes pnpm's release-age
policy. We implement the three-message sync protocol ourselves in `packages/shared/src/realtime.ts`
rather than depending on `y-protocols`: it is about 40 lines, and owning it lets the server validate
every frame before Yjs sees it. Presence (awareness) frames are accepted and ignored until phase 5.

## ADR-023 WebSocket handshake

Decision: the ticket travels in the first text frame after the upgrade, never in the URL, so it cannot
reach access logs, proxies or the Referer header. Flow: authenticated `POST /api/boards/:id/ws-ticket`
returns a 256-bit ticket (SHA-256 stored, 30 s lifetime, single use via one atomic `DELETE ... RETURNING`);
the browser opens `/ws` (Origin must be in the allowlist, checked before the upgrade completes) and has
5 s to send `{ticket}`. Membership is checked again at that moment, because the ticket only proves who
the user was 30 seconds ago. Failure closes the socket with 4401 (bad ticket) or 4403 (no access).

## ADR-024 Persistence and compaction

Decision: the live document sits in memory; updates are buffered for 200 ms, merged and appended to
`ydoc_updates` as one row. Compaction folds `ydoc_state` plus the stored updates into a fresh state
(dropping deleted content) after 500 rows, every 5 minutes of activity, and when the last client leaves.
Consequence: a server crash can lose at most the last 200 ms of edits; clients still hold them and resend
them on reconnect, because the sync handshake exchanges state vectors.

## ADR-025 What the server validates in the document

Decision: the server enforces who may write (role), frame size, rate, total document bytes and the number
of objects, and refuses updates that depend on unknown state. When one update would push the object count
over the limit, the server removes exactly the keys that update added and disconnects the sender. It does
not validate the shape of individual objects: editors are trusted collaborators, and the renderer in
phase 4 must parse every object defensively and draw text as text. Object schemas inside Yjs maps cannot
be enforced without deep inspection of each update, which is out of proportion for this project.

## ADR-026 Revocation latency

Decision: membership is re-read from the database every 5 s for each open board, and immediately after any
API call that changes roles, removes members or deletes the board. A removed member's socket is closed
(4403); a role change is applied to the live connection and announced to it.

## ADR-027 Web dependencies

Decision: `react` and `react-dom` 19 (UI shell), `vite` and `@vitejs/plugin-react` (build and dev server,
same-origin proxy to the API), `rbush` (spatial index for hit-testing and viewport culling), `yjs` and `lib0`
(client side of the sync protocol), and `@playwright/test` (end-to-end tests with two browser contexts).
All are maintained, MIT licensed except Playwright (Apache-2.0), and pinned by the lockfile. `ws` and
`@types/*` are dev-only (the seeding client in the performance test and type declarations). No state
manager, router, CSS framework or canvas library was added: routing is a 20-line hash parser and the
editor is plain Canvas 2D.

## ADR-028 Document object model

Decision: the document holds one top-level `Y.Map` named `objects`; each entry is a `Y.Map` of primitive
properties (id, type, x, y, w, h, rotation, z, stroke, fill, strokeWidth, text, fontSize, group, points).
Concurrent edits to different properties of the same object merge; edits to the same property resolve by
last-writer-wins. Everything read back goes through `parseObject()` (zod, in `packages/shared`): unknown
types, non-finite or huge numbers, non-hex colours, oversized text or point lists and entries whose `id`
differs from their key are ignored, never drawn. This closes the residual risk recorded in ADR-025 on the
client side.

## ADR-029 Per-user undo and redo

Decision: `Y.UndoManager` tracks only transactions with the local origin, so undo reverts the user's own
changes and never those of collaborators. Each pointer gesture and each keyboard command is one undo step
(`stopCapturing()` at gesture boundaries). Viewers never create local transactions.

## ADR-030 Rendering

Decision: Canvas 2D with a dirty-flag `requestAnimationFrame` loop, device-pixel-ratio scaling, viewport
culling through the spatial index and skipping of sub-pixel objects. Konva was not needed: the performance
test with 2,000 objects holds the frame budget (see README). All text is drawn with `fillText`; the only
DOM text input is a `<textarea>` whose value is read as plain text. The freehand preview is local until the
pointer is released, so a stroke is one object, not hundreds of intermediate updates.

## ADR-031 Development proxy and CSP

Decision: in development Vite serves the app on `localhost:5173` and proxies `/api` and `/ws` to the API,
so cookies, `Origin` checks and the WebSocket path behave as in production. The strict production CSP for
the web app is set and verified in phase 7; the app already avoids inline scripts, inline `style`
attributes on static elements and `innerHTML`. Known exception: the text editor overlay positions itself
with a computed `style` attribute (CSSOM, allowed by `style-src-attr` only if enabled); phase 7 will move it
to CSS custom properties set through the CSSOM so `unsafe-inline` is never needed.

## ADR-032 Presence protocol

Decision: presence travels in the existing awareness frame as small JSON (no `y-protocols` dependency).
A client may send only `{color, cursor}`: the colour must be one of the palette values and the cursor is
`null` or two finite numbers within the coordinate limit. Any other shape, extra field, invalid UTF-8 or
payload over 512 bytes closes the connection with 1007. Identity is stamped by the server: the relayed
peer carries the account's display name (read from the database, trimmed, control characters removed, 40
characters at most), the user id and a random per-connection id. A client therefore cannot impersonate
another person, which is stricter than only validating a name it chooses. Presence is relayed only to
connections of the same board, is never persisted and is sent as a snapshot to late joiners; a `leave` is
broadcast when a socket closes for any reason, including revocation. Viewers may show a cursor: presence
is not a document write. The client throttles cursor updates to about 20 per second and the existing
per-connection token bucket still bounds floods.

## ADR-033 Connection state in the browser

Decision: the status bar shows connecting, online, offline and no-access states, and an offline banner
tells the user that edits continue locally. The sync provider listens for the browser's `offline` and
`online` events, so a dropped network is noticed at once and a returning one reconnects without waiting
for the backoff timer. Local edits made while offline stay in the document and are exchanged by the sync
handshake. The full offline and reconnection test matrix belongs to phase 6.

## ADR-034 Versions and restore

Decision: a version is a JSON snapshot of the board's objects in `board_versions` (jsonb), not a raw
Yjs update. The server builds it from the live document through `parseObject`, so invalid entries are
never stored, and on restore the data is validated again before it touches the document. Restore is an
ordinary Yjs transaction that makes the live objects equal to the snapshot (deleting extras, updating
changed properties), so connected clients receive it as a normal update and the CRDT history is kept.
Before every restore the current state is saved as an automatic "Antes de restaurar" version, so a
restore can itself be undone. Roles: every member can list, editors and owners can create, only the owner
can restore or delete. A version id is always looked up together with the board id from the URL.
Limit: 30 per board; when full, the oldest automatic one is dropped, and if all are named the request is
refused (409). An automatic snapshot is also taken when the last person leaves a changed board, at most
one per 10 minutes. Versions are deleted with the board; the author link is nulled when an account is
erased. Consequence: a snapshot restores objects, not the CRDT's internal history.

## ADR-035 Exports

Decision: SVG and PNG are produced in the browser from the validated scene, covering the whole board
rather than the viewport. The SVG builder only ever emits numbers formatted by one helper, colours that
match `^#[0-9a-f]{6}$` (otherwise a default) and text passed through an XML escaper that also removes
characters illegal in XML. It uses a fixed set of elements and attributes and no ids, links, styles,
scripts or foreign content; a test enforces that allow-list on hostile input. PNG reuses the on-screen
renderer on an off-screen canvas capped at 8192 px per side. File names are reduced to letters, digits,
`_` and `-`. Text width in the SVG uses an average glyph advance, so line breaks can differ slightly from
the canvas.

## ADR-036 Offline editing and reconnection

Decision: no separate offline queue. Edits made while disconnected live in the local Yjs document, and the
state-vector handshake on reconnect sends exactly what the server is missing and fetches what the client
is missing, so concurrent offline edits from several people merge without loss. The provider retries with
jittered exponential backoff (capped at 10 s), reconnects immediately when the browser reports it is
online again, and fetches a fresh one-time ticket for every attempt. Limitation: edits live only in memory,
so closing the tab while offline loses them (IndexedDB persistence was not added: it would put board
content in browser storage, which needs its own threat review).

## ADR-037 Serving the web app and its content security policy

Decision: when `WEB_DIST` points to the built web app, the API server serves it. Files are read once at
startup into a map keyed by URL path, and requests are answered only from that map, so no request path
ever reaches the file system (no `..` or encoding trick can leave the directory, and no new dependency is
needed). Pages carry `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src
'self'` plus the `ws(s)` form of each allowed origin (not every browser matches `ws:` against `'self'`),
`base-uri 'none'`, `form-action 'self'`, `frame-ancestors 'none'`, `object-src 'none'` and
`require-trusted-types-for 'script'`. There is no `unsafe-inline` and no `unsafe-eval`. API responses keep
`default-src 'none'` and `no-store`; hashed assets are cached for a year. Trusted Types exposed one real
problem: zod probes `new Function` at start-up, which the policy blocks. The browser entry now imports
`@lienzo/shared/jitless` first, which turns that probe off. Verified in a real browser against the
production build (`e2e/production.spec.ts`): no policy violations while drawing, editing text, exporting
and opening panels. Consequence: restart the server after rebuilding the web app, because assets are
loaded once.

## ADR-038 Uniform errors from the router

Decision: Fastify's `frameworkErrors` hook returns `{"error":"invalid_request"}` for errors raised by the
router itself. Found by the HTTP fuzzer: an over-long path parameter produced a 414 whose body repeated
the request path and an internal error code (`FST_ERR_MAX_PARAM_LENGTH`), which discloses the framework
and reflects input.

## ADR-039 Fuzzing and load testing

Decision: fuzzers are ordinary integration tests with a seeded generator (`FUZZ_SEED` replays a failure).
The HTTP fuzzer sends 1,500 requests with hostile bodies, wrong content types, prototype-pollution keys,
SQL and path payloads and malformed identifiers to every route, and fails on any 5xx or any response that
leaks a stack, path or database message. The WebSocket fuzzers send random, mutated, truncated and
oversized frames after authentication, garbage before authentication, and a connection flood, while a
bystander keeps editing; close code 1011 (internal error) is always a failure. The load test
(`pnpm --filter @lienzo/server load`) runs separately: N real WebSocket clients on one board, each making
10 edits a second, measuring from the edit to its arrival on every other client. Client and server share
one Node process and one event loop, so figures are pessimistic for the server and the benchmark degrades
when the client side saturates first.

## ADR-040 Accessibility tooling and licences

Decision: `@axe-core/playwright` (dev only, MPL-2.0 like `axe-core`) checks WCAG 2.0/2.1 A and AA rules on
the login, registration, board list, editor, share and history screens. MPL-2.0 is file-level copyleft and
applies to modifications of those files; the packages are used unmodified, only in tests, and never shipped.
Every production dependency is MIT, ISC, Apache-2.0 or BSD. Automated checks find only part of the
problems, so they are complemented by a keyboard test, but drawing itself still needs a pointer.

## ADR-041 Production image and compose stack

Decision: one multi-stage `Dockerfile`. The build stage installs from the lockfile, builds the web app and
bundles the server with esbuild (already in the lockfile through Vite; pinned as a direct dev dependency of
the server) into three plain files: server, migrate and seed. Workspace code is bundled; third-party
packages stay external and are installed with `pnpm deploy --prod`, so native `argon2` keeps its prebuilt
binary and the image has no TypeScript runtime, no dev dependencies and no sources. The runtime stage uses
the Node 22 Debian slim image pinned by digest, runs as the unprivileged `node` user, and is meant to run
with a read-only file system, no capabilities and `no-new-privileges`; compose sets all three. Migrations
run as a separate one-shot service that alone receives the migrator password, so the long-running app
holds only the DML-only role. The compose app is bound to 127.0.0.1 and starts in production mode, which
means plain HTTP works only on `localhost`. A fresh clone needs no manual step: the root `prepare` script
creates `.env` with random secrets when it is missing.

## ADR-042 Demo seed

Decision: `dist/seed.mjs` creates three accounts (owner, editor, viewer), one board with content and one
saved version. It uses the same code paths as the app (argon2id hash, validated objects, version helper),
prints a random password once, refuses to overwrite existing demo accounts without `--reset`, and in
production refuses to run unless `DEMO_SEED=yes`. The accounts use the reserved `.example` domain.

## ADR-043 Account controls in the interface

Decision: found while writing the privacy policy that data export and account erasure existed in the API
and tests but not in the interface, so a user could not exercise the right the policy promises. The board
list now has "Descargar mis datos" and "Eliminar mi cuenta" (password re-entry), covered by an e2e test
that also proves the erased account can no longer sign in.

## ADR-044 No automated dependency pull requests

Decision: the Dependabot configuration was removed after the first publication, so that no automated account
opens pull requests or becomes a contributor. What stays: exact versions with a committed lockfile,
`pnpm audit` in CI, the image scan and CodeQL. What is lost: nobody is told about a new version or advisory
until CI next runs. Updates are now a manual task (`pnpm outdated`, `pnpm audit:deps`, and the pinned action
and base-image digests), applied by hand and verified like any other change.
