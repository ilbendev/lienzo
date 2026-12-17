# Lienzo

Real-time collaborative whiteboard. Work in progress; the full README arrives in phase 8.

## Development (current state)

```sh
npx pnpm@12.29.0 install
npx pnpm@12.29.0 setup:env        # creates .env with random local secrets
docker compose up -d --wait db    # PostgreSQL 16 with migrator and app roles
npx pnpm@12.29.0 --filter @lienzo/server migrate
npx pnpm@12.29.0 --filter @lienzo/server dev
npx pnpm@12.29.0 test             # integration tests use a throwaway database on the same server
```
