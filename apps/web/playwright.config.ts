import { defineConfig } from '@playwright/test';

// PW_CHANNEL=msedge or chrome reuses an installed browser (no download); CI installs chromium.
const channel = process.env['PW_CHANNEL'];
// Set LIENZO_API_PORT when 3000 is taken by something else.
const apiPort = process.env['LIENZO_API_PORT'] ?? '3000';

export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/global-setup.ts',
  timeout: 90_000,
  workers: 1,
  fullyParallel: false,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:5173',
    ...(channel ? { channel } : {}),
    trace: 'retain-on-failure',
  },
  webServer: [
    {
      command: 'node --env-file-if-exists=../../.env --import tsx src/index.ts',
      cwd: '../server',
      env: { PORT: apiPort },
      url: `http://127.0.0.1:${apiPort}/api/auth/me`,
      reuseExistingServer: true,
      timeout: 60_000,
    },
    {
      command: 'npx --no-install vite',
      env: { LIENZO_API: `http://127.0.0.1:${apiPort}` },
      url: 'http://localhost:5173',
      reuseExistingServer: true,
      timeout: 60_000,
    },
  ],
});
