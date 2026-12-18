// In a git checkout: installs the git hooks and creates .env if missing. No-op in CI images and tarballs.
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

if (process.env.CI || !existsSync('.git')) process.exit(0);
// A fresh clone gets a .env with random local secrets, so `docker compose up` works right away.
spawnSync(process.execPath, ['scripts/init-env.mjs'], { stdio: 'inherit' });
const result = spawnSync('husky', { stdio: 'inherit', shell: true });
process.exit(result.status ?? 0);
