import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export default function globalSetup(): void {
  // The production-build spec serves apps/web/dist from the API server, so build it first.
  const vite = join(
    dirname(createRequire(import.meta.url).resolve('vite/package.json')),
    'bin',
    'vite.js',
  );
  execFileSync(process.execPath, [vite, 'build'], {
    cwd: fileURLToPath(new URL('..', import.meta.url)),
    stdio: 'inherit',
  });
  execFileSync(
    process.execPath,
    ['--env-file-if-exists=../../.env', '--import', 'tsx', 'src/db/e2e-prepare.ts'],
    {
      cwd: fileURLToPath(new URL('../../server', import.meta.url)),
      stdio: 'inherit',
    },
  );
}
