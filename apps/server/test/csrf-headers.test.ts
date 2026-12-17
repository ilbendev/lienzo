import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { STRONG_PASSWORD, makeApp, post, uniqueEmail, uniqueIp, type TestApp } from './helpers.js';

let t: TestApp;
beforeAll(async () => {
  t = await makeApp();
});
afterAll(async () => {
  await t.close();
});

const attempt = (headers: Record<string, string | undefined>) => {
  const email = uniqueEmail();
  return post(t.app, '/api/auth/register', {
    ip: uniqueIp(),
    headers,
    body: { email, displayName: 'Csrf Test', password: STRONG_PASSWORD },
  }).then(async (res) => ({
    res,
    created: await t.db.selectFrom('users').select('id').where('email', '=', email).execute(),
  }));
};

describe('CSRF protection on state-changing requests', () => {
  it.each([
    ['missing Origin', { origin: undefined }],
    ['foreign Origin', { origin: 'https://evil.example' }],
    ['Origin with a lookalike host', { origin: 'http://localhost:5173.evil.example' }],
    ['cross-site Sec-Fetch-Site', { 'sec-fetch-site': 'cross-site' }],
    ['Sec-Fetch-Site none', { 'sec-fetch-site': 'none' }],
    ['missing custom header', { 'x-requested-with': undefined }],
    ['wrong custom header', { 'x-requested-with': 'XMLHttpRequest' }],
  ])('blocks %s and changes nothing', async (_label, headers) => {
    const { res, created } = await attempt(headers);
    expect(res.statusCode).toBe(403);
    expect(created).toHaveLength(0);
  });

  it('allows the same request when all checks pass', async () => {
    const { res, created } = await attempt({});
    expect(res.statusCode).toBe(201);
    expect(created).toHaveLength(1);
  });
});

describe('response hardening', () => {
  it('sends security headers and never caches API responses', async () => {
    const res = await t.app.inject({ method: 'GET', url: '/api/auth/me' });
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['referrer-policy']).toBe('no-referrer');
    expect(res.headers['strict-transport-security']).toContain('max-age=');
    expect(res.headers['cross-origin-opener-policy']).toBe('same-origin');
    expect(res.headers['permissions-policy']).toBeTruthy();
    expect(res.headers['content-security-policy']).not.toContain('unsafe-inline');
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('answers unknown routes with a generic JSON 404', async () => {
    const res = await t.app.inject({ method: 'GET', url: '/nope' });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: 'not_found' });
  });

  it('rejects oversized bodies', async () => {
    const res = await post(t.app, '/api/auth/login', {
      ip: uniqueIp(),
      body: { email: uniqueEmail(), password: 'x'.repeat(20_000) },
    });
    expect(res.statusCode).toBe(413);
  });
});

describe('logging hygiene', () => {
  it('never writes passwords, cookies or tokens to the logs', async () => {
    const secret = 'unique-password-for-log-test-123';
    const email = uniqueEmail();
    const reg = await post(t.app, '/api/auth/register', {
      ip: uniqueIp(),
      body: { email, displayName: 'Log Test', password: secret },
    });
    const rt = reg.cookies.find((c) => c.name === 'lienzo_rt')?.value ?? '';
    await post(t.app, '/api/auth/refresh', { ip: uniqueIp(), cookies: { lienzo_rt: rt } });
    await post(t.app, '/api/auth/login', {
      ip: uniqueIp(),
      body: { email, password: 'wrong wrong wrong' },
    });
    const all = t.logs.join('\n');
    expect(all.length).toBeGreaterThan(0);
    for (const forbidden of [
      secret,
      'wrong wrong wrong',
      rt,
      reg.cookies.find((c) => c.name === 'lienzo_at')?.value ?? 'x',
    ]) {
      expect(all).not.toContain(forbidden);
    }
  });
});
