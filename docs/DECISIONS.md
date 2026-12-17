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
Consequence: a revoked session or deleted account stays valid for up to 10 minutes on plain REST
calls. Real-time connections (phase 3) re-check membership against the database periodically, which
is where revocation must be fast.

## ADR-017 Registration reveals whether an email exists

Decision: duplicate registration answers a generic 409 and costs the same as a success (the password
is hashed first), but the 409 still tells the caller the address is taken. Without email verification
this cannot be hidden. It is bounded by per-IP and per-address registration limits. Login, which is
the high-value oracle, is fully uniform in status, body and timing.
