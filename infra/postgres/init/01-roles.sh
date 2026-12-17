#!/bin/sh
# Creates two roles: the migrator owns the schema, the app role can only read/write rows.
set -eu
psql -v ON_ERROR_STOP=1 -U postgres -d lienzo \
  -v migrator_pw="$MIGRATOR_PASSWORD" -v app_pw="$APP_PASSWORD" <<'SQL'
CREATE ROLE lienzo_migrator LOGIN PASSWORD :'migrator_pw';
CREATE ROLE lienzo_app LOGIN PASSWORD :'app_pw' NOSUPERUSER NOCREATEDB NOCREATEROLE;

REVOKE ALL ON DATABASE lienzo FROM PUBLIC;
GRANT CONNECT ON DATABASE lienzo TO lienzo_migrator, lienzo_app;

REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT ALL ON SCHEMA public TO lienzo_migrator;
GRANT USAGE ON SCHEMA public TO lienzo_app;

-- Anything the migrator creates is automatically usable (DML only) by the app role.
ALTER DEFAULT PRIVILEGES FOR ROLE lienzo_migrator IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO lienzo_app;
ALTER DEFAULT PRIVILEGES FOR ROLE lienzo_migrator IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO lienzo_app;
SQL
