#!/bin/sh
# Creates two roles: the migrator owns the schema, the app role can only read/write rows.
set -eu
psql -v ON_ERROR_STOP=1 -U postgres -d lienzo \
  -v migrator_pw="$MIGRATOR_PASSWORD" -v app_pw="$APP_PASSWORD" <<'SQL'
CREATE ROLE lienzo_migrator LOGIN PASSWORD :'migrator_pw';
CREATE ROLE lienzo_app LOGIN PASSWORD :'app_pw' NOSUPERUSER NOCREATEDB NOCREATEROLE;
SQL
psql -v ON_ERROR_STOP=1 -U postgres -d lienzo -f /grants.sql
