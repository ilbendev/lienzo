import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { runMigrations } from './migrate.js';

// Local and CI end-to-end runs only. Applies migrations and clears the sign-up counters, so repeated
// runs from one IP do not trip the (intentionally strict) registration limits.
const url = process.env['MIGRATION_DATABASE_URL'];
if (!url) throw new Error('MIGRATION_DATABASE_URL is required');
await runMigrations(url, fileURLToPath(new URL('../../migrations', import.meta.url)));
const client = new pg.Client({ connectionString: url });
await client.connect();
await client.query('DELETE FROM auth_throttle');
await client.end();
