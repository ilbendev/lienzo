import { fileURLToPath } from 'node:url';
import { runMigrations } from './migrate.js';

const url = process.env['MIGRATION_DATABASE_URL'];
if (!url) {
  console.error('MIGRATION_DATABASE_URL is required');
  process.exit(1);
}
const dir = fileURLToPath(new URL('../../migrations', import.meta.url));
const applied = await runMigrations(url, dir);
console.log(applied.length ? `Applied: ${applied.join(', ')}` : 'Database is up to date.');
