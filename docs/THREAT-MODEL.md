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
