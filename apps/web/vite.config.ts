import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const api = process.env['LIENZO_API'] ?? 'http://127.0.0.1:3000';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    // Same-origin in development: cookies, Origin checks and the WebSocket path behave like production.
    proxy: {
      '/api': { target: api },
      '/ws': { target: api, ws: true },
    },
  },
  build: { sourcemap: false },
});
