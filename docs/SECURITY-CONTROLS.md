# Security controls

Each control maps to the file that implements it and the test that proves it.
Controls not yet built are marked `planned` with the phase that delivers them.

| Control                                                                | File                                                   | Test                                           | Status            |
| ---------------------------------------------------------------------- | ------------------------------------------------------ | ---------------------------------------------- | ----------------- |
| Fail-fast environment validation, no placeholder secrets in production | `apps/server/src/config/env.ts`                        | `apps/server/src/config/env.test.ts`           | done (phase 0)    |
| Secret scanning on commit and in CI                                    | `scripts/scan-secrets.mjs`, `.github/workflows/ci.yml` | manual: staged fake secret is rejected         | done (phase 0)    |
| No `innerHTML` / `dangerouslySetInnerHTML`                             | `eslint.config.js`                                     | lint run                                       | done (phase 0)    |
| Least-privilege database roles (migrator vs app)                       | `infra/postgres/init/01-roles.sh`                      | manual in phase 0, integration test in phase 1 | done (phase 0)    |
| CI actions pinned by SHA, read-only token                              | `.github/workflows/*.yml`                              | review                                         | done (phase 0)    |
| Accounts, sessions, rate limits                                        | —                                                      | —                                              | planned (phase 1) |
