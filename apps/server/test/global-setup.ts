import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import type { TestProject } from 'vitest/node';
import { runMigrations } from '../src/db/migrate.js';

declare module 'vitest' {
  export interface ProvidedContext {
    appDbUrl: string;
    migratorDbUrl: string;
  }
}

const root = fileURLToPath(new URL('../../../', import.meta.url));
const need = (name: string): string => {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required to run integration tests (see .env.example)`);
  return value;
};

/**
 * Creates a throwaway database on the real PostgreSQL server, applies the same grants and
 * migrations as production, and drops it afterwards. No mocks.
 */
export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  if (existsSync(`${root}.env`)) process.loadEnvFile(`${root}.env`);
  const host = process.env['TEST_PG_HOST'] ?? 'localhost:5432';
  const url = (user: string, password: string, db: string): string =>
    `postgres://${user}:${encodeURIComponent(password)}@${host}/${db}`;

  const adminPassword = need('POSTGRES_PASSWORD');
  const migratorPassword = need('MIGRATOR_PASSWORD');
  const appPassword = need('APP_PASSWORD');
  const dbName = `lienzo_test_${randomBytes(6).toString('hex')}`;

  const admin = new pg.Client({ connectionString: url('postgres', adminPassword, 'postgres') });
  await admin.connect();
  for (const [role, password, extra] of [
    ['lienzo_migrator', migratorPassword, ''],
    ['lienzo_app', appPassword, 'NOSUPERUSER NOCREATEDB NOCREATEROLE'],
  ] as const) {
    const exists = await admin.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [role]);
    if (exists.rowCount === 0) {
      const literal = (
        await admin.query<{ q: string }>('SELECT quote_literal($1) AS q', [password])
      ).rows[0];
      await admin.query(`CREATE ROLE ${role} LOGIN ${extra} PASSWORD ${literal?.q ?? "''"}`);
    }
  }
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();

  const scoped = new pg.Client({ connectionString: url('postgres', adminPassword, dbName) });
  await scoped.connect();
  await scoped.query(await readFile(`${root}infra/postgres/grants.sql`, 'utf8'));
  await scoped.end();

  const migratorDbUrl = url('lienzo_migrator', migratorPassword, dbName);
  await runMigrations(migratorDbUrl, fileURLToPath(new URL('../migrations', import.meta.url)));

  project.provide('appDbUrl', url('lienzo_app', appPassword, dbName));
  project.provide('migratorDbUrl', migratorDbUrl);

  return async () => {
    const cleanup = new pg.Client({ connectionString: url('postgres', adminPassword, 'postgres') });
    await cleanup.connect();
    await cleanup.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
    await cleanup.end();
  };
}
