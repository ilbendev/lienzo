import { defineConfig } from '@playwright/test';

// PW_CHANNEL=msedge or chrome reuses an installed browser (no download); CI installs chromium.
const channel = process.env['PW_CHANNEL'];
// Set LIENZO_API_PORT when 3000 is taken by something else.
const prodPort = process.env['LIENZO_PROD_PORT'] ?? '3200';
const apiPort = process.env['LIENZO_API_PORT'] ?? '3000';
// Set LIENZO_WEB_PORT when another project's dev server holds 5173.
const webPort = process.env['LIENZO_WEB_PORT'] ?? '5173';
const webUrl = `http://localhost:${webPort}`;

export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/global-setup.ts',
  timeout: 90_000,
  workers: 1,
  fullyParallel: false,
  reporter: [['list']],
  use: {
    baseURL: webUrl,
    ...(channel ? { channel } : {}),
    trace: 'retain-on-failure',
  },
  webServer: [
    {
      // The built app served by the API itself, with the production content security policy.
      command: 'node --env-file-if-exists=../../.env --import tsx src/index.ts',
      cwd: '../server',
      env: {
        PORT: prodPort,
        ALLOWED_ORIGINS: `http://localhost:${prodPort}`,
        WEB_DIST: '../web/dist',
      },
      url: `http://127.0.0.1:${prodPort}/api/auth/me`,
      reuseExistingServer: true,
      timeout: 60_000,
    },
    {
      command: 'node --env-file-if-exists=../../.env --import tsx src/index.ts',
      cwd: '../server',
      env: { PORT: apiPort, ALLOWED_ORIGINS: webUrl },
      url: `http://127.0.0.1:${apiPort}/api/auth/me`,
      reuseExistingServer: true,
      timeout: 60_000,
    },
    {
      command: `npx --no-install vite --port ${webPort} --strictPort`,
      env: { LIENZO_API: `http://127.0.0.1:${apiPort}` },
      url: webUrl,
      reuseExistingServer: true,
      timeout: 60_000,
    },
  ],
});
