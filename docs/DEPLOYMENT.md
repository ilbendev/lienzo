# Deployment guide

This describes how to run Lienzo on a server you control. Nothing here has been deployed or tested on a
public host; the container, its database and the local stack were verified with `docker compose` only.

## What you run

One container (the image built by the `Dockerfile`) that serves the web app, the REST API and the WebSocket
endpoint on one port, plus PostgreSQL 16. Run **one** instance of the app container: live documents and
presence are held in that process, so several instances would split a board between them (see the threat
model, residual risk 1).

## Requirements

- A host with Docker, a DNS name, and a reverse proxy that terminates **HTTPS** and passes WebSocket
  upgrades. Session cookies are `Secure`, so the app does not work over plain HTTP except on `localhost`.
- PostgreSQL 16 with two roles: a migrator that owns the schema and an application role with only
  `SELECT`, `INSERT`, `UPDATE` and `DELETE`. `infra/postgres/init/01-roles.sh` and `grants.sql` create
  them; reuse them if you bring your own database.

## Configuration

All settings are environment variables, validated at start-up. The server refuses to start in production
with a placeholder or short secret.

| Variable                 | Purpose                                                                   |
| ------------------------ | ------------------------------------------------------------------------- |
| `NODE_ENV`               | `production`                                                              |
| `PORT`, `HOST`           | Listening address inside the container (`3000`, `0.0.0.0`)                |
| `ALLOWED_ORIGINS`        | Exact public origin(s), for example `https://lienzo.example.org`          |
| `DATABASE_URL`           | Connection string for the **application** role                            |
| `MIGRATION_DATABASE_URL` | Connection string for the **migrator** role; only the migrate step has it |
| `JWT_ACCESS_SECRET`      | At least 32 random characters; generate with `openssl rand -base64 48`    |
| `TRUST_PROXY`            | `true` only behind your own reverse proxy (see below)                     |
| `LOG_LEVEL`              | `info` by default                                                         |

Never reuse the values from a development `.env`. Keep real secrets in the host's secret store or an
environment file readable only by the service account; do not commit them.

## Steps

1. Build the image: `docker build -t lienzo:1 .`
2. Provision the database and roles, then run the migrations with the migrator credentials:
   `docker run --rm -e MIGRATION_DATABASE_URL=... lienzo:1 node dist/migrate.mjs`
3. Start the app with the application role only, read-only and without capabilities:
   `docker run -d --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges:true -p 127.0.0.1:3000:3000 -e ... lienzo:1`
4. Put the reverse proxy in front and set `TRUST_PROXY=true`.
5. Check `https://your-host/` loads, then register an account and open a board in two browsers.

Run the migration step again on every upgrade, before starting the new version. Migrations are applied in
order, once each, under an advisory lock.

## Reverse proxy

- Forward `X-Forwarded-For` and `X-Forwarded-Proto`, and overwrite (do not append to) any value the client
  sends. With `TRUST_PROXY=true` the per-IP limits and audit log use that address. If the proxy is missing
  or wrong, either every user shares one limit bucket or the limits can be dodged by spoofing the header.
- Allow WebSocket upgrades on `/ws` and keep read timeouts above the 15 second heartbeat.
- The application already sends HSTS, a strict CSP and the other security headers. Do not weaken them in
  the proxy. Redirect HTTP to HTTPS there.
- Do not expose PostgreSQL to the internet.

## Operations

- **Backups:** back up the database (`pg_dump`, or volume snapshots) and test a restore. Board state lives
  only there.
- **Logs:** JSON on stdout. Passwords, tokens and board content are never logged; request metadata and
  client IPs are. Rotate them with your log driver.
- **Security events** (sign-ins, token reuse, invitations, exports, erasures) go to the `audit_log` table.
  No automatic purge exists yet; set your own retention and delete old rows with the migrator role (the
  application role cannot delete them, by design).
- **Updates:** rebuild the image regularly to pick up base-image fixes, and run `pnpm audit:deps`.
- **Secrets rotation:** changing `JWT_ACCESS_SECRET` signs everyone out; refresh tokens are stored hashed
  and remain valid, so sessions renew on the next request.

## Not covered

TLS certificates, DNS, firewall rules, monitoring and alerting, multi-instance scaling and a managed
database are yours to provide. Review `docs/THREAT-MODEL.md` (residual risks) before exposing it.
