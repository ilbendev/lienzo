import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  STRONG_PASSWORD,
  cookieValue,
  makeApp,
  post,
  registerUser,
  uniqueEmail,
  uniqueIp,
  type TestApp,
} from './helpers.js';

let t: TestApp;
beforeAll(async () => {
  t = await makeApp();
});
afterAll(async () => {
  await t.close();
});

describe('POST /api/auth/register', () => {
  it('creates the account and sets hardened cookies, with no token in the body', async () => {
    const { res, email } = await registerUser(t);
    expect(res.statusCode).toBe(201);
    expect(res.json()).toEqual({
      user: { id: expect.any(String) as string, email, displayName: 'Test User' },
    });
    expect(JSON.stringify(res.json())).not.toMatch(/token|hash|password/i);

    for (const name of ['lienzo_at', 'lienzo_rt']) {
      const cookie = res.cookies.find((c) => c.name === name);
      expect(cookie, name).toBeDefined();
      expect(cookie).toMatchObject({ httpOnly: true, secure: true, sameSite: 'Strict' });
    }
    expect(res.cookies.find((c) => c.name === 'lienzo_rt')?.path).toBe('/api/auth');
  });

  it('stores an argon2id hash, never the password', async () => {
    const { email } = await registerUser(t);
    const row = await t.db
      .selectFrom('users')
      .select('password_hash')
      .where('email', '=', email)
      .executeTakeFirstOrThrow();
    expect(row.password_hash).toMatch(/^\$argon2id\$/);
    expect(row.password_hash).not.toContain(STRONG_PASSWORD);
  });

  it('normalises the email and refuses duplicates with a generic error', async () => {
    const email = uniqueEmail();
    expect((await registerUser(t, uniqueIp(), email)).res.statusCode).toBe(201);
    const dup = await registerUser(t, uniqueIp(), email.toUpperCase());
    expect(dup.res.statusCode).toBe(409);
    expect(dup.res.json()).toEqual({ error: 'registration_failed' });
  });

  it.each([
    ['short password', { password: 'short' }],
    ['huge password', { password: 'a'.repeat(129) }],
    ['bad email', { email: 'not-an-email' }],
    ['empty name', { displayName: '  ' }],
    ['extra field', { isAdmin: true }],
  ])('rejects %s', async (_label, patch) => {
    const res = await post(t.app, '/api/auth/register', {
      ip: uniqueIp(),
      body: { email: uniqueEmail(), displayName: 'Test', password: STRONG_PASSWORD, ...patch },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: 'invalid_request' });
  });

  it('rejects common passwords', async () => {
    const res = await registerUser(t, uniqueIp(), uniqueEmail(), 'Password123456');
    expect(res.res.statusCode).toBe(400);
    expect(res.res.json()).toMatchObject({ error: 'weak_password', reason: 'common' });
    expect(cookieValue(res.res, 'lienzo_at')).toBeUndefined();
  });

  it('rate limits registration per IP and answers 429 with Retry-After', async () => {
    const ip = uniqueIp();
    const statuses: number[] = [];
    for (let i = 0; i < 12; i += 1) {
      statuses.push((await registerUser(t, ip)).res.statusCode);
    }
    expect(statuses.slice(0, 10).every((s) => s === 201)).toBe(true);
    const blocked = await registerUser(t, ip);
    expect(blocked.res.statusCode).toBe(429);
    expect(Number(blocked.res.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('rate limits repeated registration attempts for the same email across IPs', async () => {
    const email = uniqueEmail();
    for (let i = 0; i < 3; i += 1) await registerUser(t, uniqueIp(), email);
    expect((await registerUser(t, uniqueIp(), email)).res.statusCode).toBe(429);
  });
});
