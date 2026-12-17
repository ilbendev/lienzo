import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export default function globalSetup(): void {
  execFileSync(
    process.execPath,
    ['--env-file-if-exists=../../.env', '--import', 'tsx', 'src/db/e2e-prepare.ts'],
    {
      cwd: fileURLToPath(new URL('../../server', import.meta.url)),
      stdio: 'inherit',
    },
  );
}
