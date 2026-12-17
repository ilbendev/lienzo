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
