// Bundles the server into plain ESM files so the image needs no TypeScript runtime.
// Third-party packages stay external (they are installed in the image); workspace code is bundled.
import { readFileSync } from 'node:fs';
import { URL } from 'node:url';
import { build } from 'esbuild';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const external = Object.keys(pkg.dependencies).filter((name) => !name.startsWith('@lienzo/'));

await build({
  entryPoints: {
    index: 'src/index.ts',
    migrate: 'src/db/migrate-cli.ts',
    seed: 'src/db/seed.ts',
  },
  outdir: 'dist',
  outExtension: { '.js': '.mjs' },
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  external,
  sourcemap: false,
  legalComments: 'none',
  logLevel: 'info',
});
