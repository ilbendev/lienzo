# Threat model

Status: skeleton (Phase 0). Filled in progressively; reviewed in Phase 7.

Planned sections: assets, trust boundaries, STRIDE analysis, abuse cases. Every threat links to
the control that mitigates it and the test that covers it (see `SECURITY-CONTROLS.md`).

## Identity and session (phase 1)

| Threat (STRIDE)        | Abuse case                                       | Control                                                                                                | Test                                                                |
| ---------------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------- |
| Spoofing               | Credential stuffing / brute force on one account | Progressive per-account lock (5 failures, 30 s doubling to 15 min)                                     | `test/auth-login.test.ts` locks progressively                       |
| Spoofing               | Password spraying from one IP                    | Per-IP lock (20 failures)                                                                              | `test/auth-login.test.ts` locks an IP                               |
| Spoofing               | User enumeration through login                   | Same status, body and verification cost for unknown accounts                                           | `test/auth-login.test.ts` same answer                               |
| Spoofing               | Stolen refresh token replayed                    | Rotation with reuse detection, family revocation                                                       | `test/auth-session.test.ts` detects reuse                           |
| Spoofing               | Forged or `alg=none` access token                | HS256 only, issuer/audience/expiry enforced                                                            | `test/auth-session.test.ts` rejects tampered                        |
| Tampering              | Cross-site request changes state                 | Origin allowlist, Sec-Fetch-Site, custom header, SameSite=Strict                                       | `test/csrf-headers.test.ts`                                         |
| Repudiation            | Disputed login or token theft                    | Append-only audit log (app role cannot update or delete)                                               | `test/throttle.test.ts` privileges, `test/auth-login.test.ts` audit |
| Information disclosure | Database leak exposes sessions                   | Refresh tokens stored as SHA-256; passwords as argon2id                                                | `test/auth-session.test.ts` hash, `test/auth-register.test.ts`      |
| Information disclosure | Secrets in logs                                  | Redaction, no bodies logged                                                                            | `test/csrf-headers.test.ts` logging hygiene                         |
| Denial of service      | Mass registration or oversized bodies            | Per-IP and per-address limits, 16 KiB body limit                                                       | `test/auth-register.test.ts`, `test/csrf-headers.test.ts`           |
| Denial of service      | Locking a victim's account on purpose            | Locks are capped at 15 min and the real owner is unaffected by the IP counter. Residual risk, accepted | documented                                                          |
| Elevation of privilege | App database role alters schema or audit rows    | Separate migrator role, DML-only app role                                                              | `test/throttle.test.ts` privileges                                  |

## Boards, membership and invitations (phase 2)

| Threat (STRIDE)        | Abuse case                                                  | Control                                              | Test                                                |
| ---------------------- | ----------------------------------------------------------- | ---------------------------------------------------- | --------------------------------------------------- |
| Elevation of privilege | Viewer or editor renames, deletes, invites or changes roles | Role x action matrix checked per request             | `test/boards-authz.test.ts` matrix                  |
| Elevation of privilege | Self-promotion to owner through role update or invite       | Owner role cannot be assigned, unique owner index    | `test/boards-authz.test.ts`, `test/invites.test.ts` |
| Information disclosure | IDOR: reading another team's board by id                    | Membership lookup, identical 404                     | `test/boards-authz.test.ts` IDOR                    |
| Information disclosure | Mixing ids (invite of board B under board A)                | Queries scoped by board id from the path             | `test/boards-authz.test.ts`                         |
| Information disclosure | Members harvest email addresses                             | Emails only visible to the owner                     | `test/boards-authz.test.ts`                         |
| Spoofing               | Guessing invite tokens                                      | 256-bit tokens, per-IP progressive lock              | `test/invites.test.ts` throttles                    |
| Spoofing               | Leaked or old invite link                                   | Expiry and revocation                                | `test/invites.test.ts`                              |
| Tampering              | Invite replay changes an existing member's role             | Existing members keep their role                     | `test/invites.test.ts`                              |
| Information disclosure | Database leak exposes invite links                          | Only token hashes stored                             | `test/invites.test.ts`                              |
| Denial of service      | Unbounded boards, members or invites                        | Per-user and per-board limits                        | `test/boards-authz.test.ts`, `test/invites.test.ts` |
| Repudiation            | Disputed role change or removal                             | Audit events with actor and target                   | `test/invites.test.ts`                              |
| Information disclosure | Stolen session wipes the account                            | Deletion needs the password and shares login lockout | `test/account.test.ts`                              |

## Real-time channel (phase 3)

| Threat (STRIDE)        | Abuse case                                                                         | Control                                                                                   | Test                                                        |
| ---------------------- | ---------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| Spoofing               | Connecting to a board without a session                                            | Ticket from authenticated HTTPS, board-bound, single use                                  | `test/realtime-sync.test.ts`, `test/realtime-abuse.test.ts` |
| Spoofing               | Replaying or stealing a ticket                                                     | 30 s lifetime, atomic single use, hashed, not in the URL                                  | `test/realtime-abuse.test.ts`                               |
| Spoofing               | Cross-site WebSocket hijacking from another origin                                 | Origin allowlist at upgrade; no cookie authentication on the socket                       | `test/realtime-abuse.test.ts`                               |
| Tampering              | Viewer sends document updates                                                      | Updates dropped, reported, audited; repeated attempts disconnect                          | `test/realtime-sync.test.ts`, `test/realtime-abuse.test.ts` |
| Tampering              | Malformed frame, update or state vector                                            | Strict decoder, pre-validation, close with 1007                                           | `test/realtime-abuse.test.ts`                               |
| Tampering              | Update referencing unseen state to bloat memory                                    | Pending structs detected and discarded, connection closed                                 | `test/realtime-abuse.test.ts`                               |
| Elevation of privilege | Revoked or demoted member keeps writing                                            | Role re-read every 5 s and on change; socket closed or downgraded                         | `test/realtime-sync.test.ts`                                |
| Denial of service      | Giant frames, message floods, connection floods                                    | Frame cap, token bucket, per-user, per-IP and per-board caps                              | `test/realtime-abuse.test.ts`                               |
| Denial of service      | Unbounded document growth                                                          | Byte cap, object cap with rollback, periodic compaction                                   | `test/realtime-abuse.test.ts`, `test/realtime-sync.test.ts` |
| Denial of service      | Dead or silent peers hold resources                                                | Ping/pong heartbeat, idle timeout, auth timeout, slow-consumer cutoff                     | `test/realtime-abuse.test.ts`                               |
| Information disclosure | Another board's content through a shared server                                    | One document per board, access decided per connection from the database                   | `test/realtime-sync.test.ts`                                |
| Tampering              | Editor writes hostile object contents (huge text, odd shapes, script-like strings) | Client parses every object with zod; invalid ones are ignored; text drawn with `fillText` | `objects.test.ts`, `editor.test.ts`                         |
| Spoofing               | Impersonating another user through presence (name or id)                           | Client sends only colour and cursor; name and id stamped by the server                    | `test/realtime-presence.test.ts`                            |
| Tampering              | Malformed or oversized presence frames                                             | Strict schema, 512-byte cap, close with 1007                                              | `presence.test.ts`, `test/realtime-presence.test.ts`        |
| Information disclosure | Presence of one board visible on another                                           | Relay filtered by board id                                                                | `test/realtime-presence.test.ts`                            |
| Elevation of privilege | Editor or viewer restores or deletes versions                                      | Restore and delete are owner-only; 403 otherwise                                          | `test/versions.test.ts`                                     |
| Elevation of privilege | Using another board's version id to read or overwrite                              | Version looked up with board id and user membership; 404 otherwise                        | `test/versions.test.ts`                                     |
| Tampering              | Hostile object content ends up in a snapshot or restore                            | Parsed on write and on restore; invalid entries dropped                                   | `test/versions.test.ts`                                     |
| Tampering              | Malicious text turned into active content in an exported SVG                       | Allow-listed elements and attributes, escaped text, strict colours                        | `export-svg.test.ts`                                        |
| Denial of service      | Filling storage with versions                                                      | 30 per board, pruning of automatic ones, 409 when all are named                           | `test/versions.test.ts`                                     |
| Residual               | Unsaved offline edits are lost if the tab closes                                   | Edits stay in memory only (no browser storage of board content)                           | documented in ADR-036                                       |
