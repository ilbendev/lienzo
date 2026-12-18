import { defineConfig } from 'vitest/config';

// `pnpm --filter @lienzo/server load`. Kept out of the normal run because it takes about 20 seconds.
export default defineConfig({
  test: {
    globalSetup: ['./test/global-setup.ts'],
    include: ['test/load.test.ts'],
    testTimeout: 120_000,
    hookTimeout: 120_000,
  },
});
