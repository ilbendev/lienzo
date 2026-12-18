import { readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, posix } from 'node:path';
import type { FastifyInstance } from 'fastify';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};

interface Asset {
  body: Buffer;
  type: string;
  immutable: boolean;
}

/** Loads every regular file once. Requests are answered from this map, so no request path ever reaches the file system. */
function loadAssets(root: string): Map<string, Asset> {
  const assets = new Map<string, Asset>();
  const walk = (dir: string, prefix: string): void => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      const url = posix.join(prefix, name);
      const info = statSync(full);
      if (info.isDirectory()) walk(full, url);
      else if (info.isFile()) {
        const type = TYPES[extname(name).toLowerCase()];
        if (type)
          assets.set(url, {
            body: readFileSync(full),
            type,
            immutable: url.startsWith('/assets/'),
          });
      }
    }
  };
  walk(root, '/');
  if (!assets.has('/index.html')) throw new Error(`no index.html in ${root}`);
  return assets;
}

/** Serves the built single-page app. The routes are marked so the security headers hook applies the page CSP. */
export function registerWeb(app: FastifyInstance, root: string): void {
  const assets = loadAssets(root);
  const handler = (path: string) => (_request: unknown, reply: import('fastify').FastifyReply) => {
    const asset = assets.get(path);
    if (!asset) return reply.code(404).send({ error: 'not_found' });
    return reply
      .header('Content-Type', asset.type)
      .header('Cache-Control', asset.immutable ? 'public, max-age=31536000, immutable' : 'no-cache')
      .send(asset.body);
  };
  const config = { web: true };
  app.get('/', { config }, handler('/index.html'));
  app.get('/index.html', { config }, handler('/index.html'));
  for (const path of assets.keys()) {
    if (path !== '/index.html') app.get(path, { config }, handler(path));
  }
}
