// pre-commit helper: scans staged changes with gitleaks (local binary, else Docker). Fails closed.
import { spawnSync } from 'node:child_process';

const run = (cmd, args) => spawnSync(cmd, args, { stdio: 'inherit' });
const has = (cmd, args) => spawnSync(cmd, args, { stdio: 'ignore' }).status === 0;

let result;
if (has('gitleaks', ['version'])) {
  result = run('gitleaks', ['git', '--staged', '--redact', '--no-banner']);
} else if (has('docker', ['version'])) {
  const root = process.cwd();
  result = run('docker', [
    'run',
    '--rm',
    '-v',
    `${root}:/repo`,
    '-w',
    '/repo',
    'zricethezav/gitleaks:v8.30.1',
    'git',
    '--staged',
    '--redact',
    '--no-banner',
  ]);
} else {
  console.error('gitleaks not found (neither binary nor Docker). Refusing to commit unscanned.');
  process.exit(1);
}
process.exit(result.status ?? 1);
