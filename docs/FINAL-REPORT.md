# Final report

Project: Lienzo, a real-time collaborative whiteboard, built in nine phases (0 to 8). This report describes the
state before the first publication: it had not been deployed anywhere and uses no real secrets.

## What was built

- **Accounts and sessions:** registration, sign-in, rotating refresh tokens with reuse detection, argon2id,
  progressive lockouts, CSRF defence, audit log.
- **Boards and permissions:** owner, editor and viewer roles from one shared matrix, enforced on every HTTP
  route and WebSocket message; invitation links (256-bit, hashed, expiring, revocable, role-limited).
- **Real-time core:** Yjs documents relayed by a custom Fastify and `ws` server, one-time WebSocket tickets,
  origin allowlist, membership revalidation, size, rate and connection limits, heartbeat, compaction.
- **Editor:** custom Canvas 2D editor with a spatial index, nine tools, grouping, layers, per-user undo,
  zoom and pan, keyboard shortcuts, text rendered as text.
- **Presence:** live cursors and participants, connection state, validated payloads.
- **Versions and offline:** named and automatic versions, restore, SVG (sanitised by construction) and PNG
  export, offline editing that merges on reconnect.
- **Hardening:** strict CSP with Trusted Types for the served app, HTTP and WebSocket fuzzing, a latency
  load test, accessibility checks with axe, dependency and licence review, a STRIDE review.
- **Closure:** production image (multi-stage, non-root, read-only), compose stack, demo seed, account
  export and erasure in the interface, deployment guide, sample privacy policy, demo script, this report.

## Verified, and how

| Claim                                                                          | Evidence                                                                                                                                                                           |
| ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm install && docker compose up` works from a clean clone                   | Cloned the repository to a new folder, ran both, got a healthy app on port 3300                                                                                                    |
| Lint, format, typecheck, tests, dependency audit pass                          | `pnpm ci:local` exit 0 in that clean clone: 381 tests, no known vulnerabilities                                                                                                    |
| End-to-end flows work in real browsers                                         | 9 Playwright tests in Edge: two-browser collaboration, presence, offline merge, versions and export, production CSP, accessibility, account erasure, frame time with 2,000 objects |
| The image is non-root, read-only, and has no fixable HIGH or CRITICAL findings | `id`, a refused write to `/app`, Trivy 0.58.2: 0 findings after removing npm and applying OS updates                                                                               |
| The containerised app serves the board and the WebSocket connects              | Signed in as the demo users in a browser against the container; 12 then 15 objects loaded, status "Conectado"                                                                      |
| Security headers and CSP in production                                         | Response headers inspected on the running container; browser run with no violations                                                                                                |
| Controls fail when removed                                                     | Mutation checks (restore scoping, version limits, router error leak, an injected missing label) were each detected by a test                                                       |

## Results against the targets

- 2,000 objects, pan and zoom: p95 frame time about 17 ms in headless Edge. This is capped by the display
  refresh rate, so it shows there is no jank, not how much headroom remains.
- Latency, 20 clients at 10 edits per second each: p95 between 9 and 34 ms across six runs, all messages
  delivered. One run failed the 150 ms budget after a long stall that I could not reproduce or explain.
- 60 clients: p95 about 570 ms, over budget. Client and server shared one process in that benchmark, so the
  true server limit is unknown.

## What was not done or not possible

- **The e2e suite is not in the GitHub workflows.** CI (lint, format, typecheck, tests, audit, secret scan),
  the image build and scan, and CodeQL run on GitHub and passed on the first publication.
- **No automated dependency updates** (ADR-044): run `pnpm outdated` and `pnpm audit:deps` periodically.
- **Not deployed.** The deployment guide is untested on a real host, behind a real proxy, with real TLS.
  `TRUST_PROXY` behaviour behind a proxy was not exercised.
- **One process only.** No shared pub/sub, so no horizontal scaling.
- **Browsers:** only Chromium (Edge). Firefox and Safari are untested, including Trusted Types support.
- **Node versions:** development used Node 26. The CI steps were later replayed on a fresh Linux clone with Node 22 (install, lint, format, typecheck, 384 tests and audit all passed); e2e tests ran on Node 26 only.
- **Automated accessibility finds a part of the problems.** No screen-reader session or contrast review by
  hand. Drawing needs a pointer.
- **Offline edits live in memory.** Closing the tab while offline loses them.
- **Audit log retention:** no automatic purge. The operator must set one (stated in the policy and guide).
- **A test-isolation flake, found and fixed after the first draft of this report:** `account.test.ts`
  (throttling through the deletion endpoint) failed once in a parallel run. Cause: a lockout test in
  `auth-login.test.ts` released the lock of **every** `login:acct:%` row with 5 failures in the shared test
  database, so it could unlock the other file's account between its 5th wrong password and the final
  request, which then deleted the account (204) instead of answering 429. A throwaway test reproduced
  exactly that (204). The login test now touches only its own account key. This was a test bug; the
  production throttle was not involved. Three full server runs passed afterwards, though the original
  window was a few hundred milliseconds wide, so that is consistent with the fix, not proof by soak.
- **An intermittent e2e failure, found and fixed after the first draft of this report:** in 1 of 7 full runs
  the offline-merge test failed after going back online. Cause: `SyncProvider.connect()` had no guard
  against overlapping attempts, so a network-back event during an in-flight attempt, or a stale retry
  timer, opened a second socket, and the replaced socket's close then reported "offline". Reproduced
  deterministically with fake sockets (2 of 3 new unit tests failed on the old code), fixed with a
  connection generation, closing the replaced socket and ignoring events from stale sockets. After the fix
  the 3 unit tests pass and 3 consecutive full e2e runs passed 9 of 9. The original failure was rare, so
  "fixed" rests on the reproduced race plus those runs, not on a long soak.
- **Penetration testing by someone else** has not happened; the fuzzers and tests are mine.

## Decisions worth knowing

All 44 are in `DECISIONS.md`. The ones that shape the system most: Yjs with a custom server (ADR on
sync), the shared authorization matrix, one-time WebSocket tickets, versions as validated snapshots,
the preloaded web assets with a strict CSP (ADR-037), the bundled server image (ADR-041).

## Pending risks, most important first

1. Single-process ceiling and the unexplained stall in the load test.
2. Unexercised deployment path, and no e2e tests in the pipeline.
3. A hostile editor can fill a board up to the size cap with arbitrary objects (clients validate on read).
4. Offline edits are not persisted.
5. Chromium-only verification.

## How to review it quickly

`README.md` for the tour, `docs/THREAT-MODEL.md` and `docs/SECURITY-CONTROLS.md` for the security story
with the test behind each control, `docs/DEPLOYMENT.md` before exposing it, and `docs/DEMO-SCRIPT.md` to
record the demo.
