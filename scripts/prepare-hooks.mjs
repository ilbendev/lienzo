// Installs git hooks when inside a git checkout; no-op in CI images and tarballs.
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

if (process.env.CI || !existsSync('.git')) process.exit(0);
const result = spawnSync('husky', { stdio: 'inherit', shell: true });
process.exit(result.status ?? 0);
