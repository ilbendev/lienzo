import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/**
 * Applies migrations and clears the sign-up counters. Registration is limited per IP on purpose, and
 * every test registers fresh users from the same address, so the counters are reset between tests.
 */
export function resetThrottle(): void {
  execFileSync(
    process.execPath,
    ['--env-file-if-exists=../../.env', '--import', 'tsx', 'src/db/e2e-prepare.ts'],
    { cwd: fileURLToPath(new URL('../../server', import.meta.url)), stdio: 'ignore' },
  );
}
