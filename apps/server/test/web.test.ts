import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeApp, type TestApp } from './helpers.js';

let t: TestApp;
let dir: string;
let secretDir: string;

beforeAll(async () => {
  secretDir = mkdtempSync(join(tmpdir(), 'lienzo-secret-'));
  writeFileSync(join(secretDir, 'secret.txt'), 'top secret');
  dir = mkdtempSync(join(tmpdir(), 'lienzo-web-'));
  mkdirSync(join(dir, 'assets'));
  writeFileSync(
    join(dir, 'index.html'),
    '<!doctype html><title>x</title><script type="module" src="/assets/app-abc.js"></script>',
  );
  writeFileSync(join(dir, 'assets', 'app-abc.js'), 'console.log(1)');
  writeFileSync(join(dir, 'assets', 'app-abc.css'), 'body{}');
  writeFileSync(join(dir, 'assets', 'notes.exe'), 'MZ');
  t = await makeApp({}, {}, dir);
});
afterAll(async () => {
  await t.close();
  rmSync(dir, { recursive: true, force: true });
  rmSync(secretDir, { recursive: true, force: true });
});

const get = (url: string) => t.app.inject({ method: 'GET', url });

describe('serving the web app', () => {
  it('serves the page with a strict content security policy and every hardening header', async () => {
    const res = await get('/');
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/html');
    const csp = String(res.headers['content-security-policy']);
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("base-uri 'none'");
    expect(csp).toContain("require-trusted-types-for 'script'");
    expect(csp).toContain('connect-src');
    expect(csp).toContain('ws://localhost:5173');
    expect(csp).not.toMatch(/unsafe-inline|unsafe-eval|\*|data:|https?:\/\/(?!localhost)/);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['referrer-policy']).toBe('no-referrer');
    expect(res.headers['strict-transport-security']).toContain('max-age=');
    expect(res.headers['cross-origin-opener-policy']).toBe('same-origin');
    expect(res.headers['permissions-policy']).toBeTruthy();
    expect(res.headers['cache-control']).toBe('no-cache');
  });

  it('caches hashed assets for a year and labels their types', async () => {
    const js = await get('/assets/app-abc.js');
    expect(js.headers['content-type']).toContain('text/javascript');
    expect(js.headers['cache-control']).toContain('immutable');
    expect((await get('/assets/app-abc.css')).headers['content-type']).toContain('text/css');
  });

  it('keeps the API strict: no-store and a policy with no sources at all', async () => {
    const res = await get('/api/auth/me');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['content-security-policy']).toBe(
      "default-src 'none'; frame-ancestors 'none'",
    );
  });

  it.each([
    '/../../etc/passwd',
    '/%2e%2e/%2e%2e/etc/passwd',
    '/assets/../../secret.txt',
    '/assets/notes.exe',
    '/assets/',
    '/assets',
    '/index.html/',
    '/\\..\\secret.txt',
  ])('does not serve %s', async (url) => {
    const res = await get(url);
    expect([400, 404]).toContain(res.statusCode);
    expect(res.body).not.toContain('top secret');
    expect(res.body).not.toContain('MZ');
  });

  it('only answers GET and HEAD for pages', async () => {
    const res = await t.app.inject({
      method: 'POST',
      url: '/',
      headers: { origin: 'http://localhost:5173', 'x-requested-with': 'lienzo' },
    });
    expect(res.statusCode).toBe(404);
  });
});
