-- Idempotent privilege setup for the database we are connected to.
-- The migrator owns the schema; the app role only gets DML on what the migrator creates.
DO $$
BEGIN
  EXECUTE format('REVOKE ALL ON DATABASE %I FROM PUBLIC', current_database());
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO lienzo_migrator, lienzo_app', current_database());
END
$$;

REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT ALL ON SCHEMA public TO lienzo_migrator;
GRANT USAGE ON SCHEMA public TO lienzo_app;

ALTER DEFAULT PRIVILEGES FOR ROLE lienzo_migrator IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO lienzo_app;
ALTER DEFAULT PRIVILEGES FOR ROLE lienzo_migrator IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO lienzo_app;
