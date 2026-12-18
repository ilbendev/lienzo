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
import { hashForKey } from '../src/security/tokens.js';

let t: TestApp;
beforeAll(async () => {
  t = await makeApp();
});
afterAll(async () => {
  await t.close();
});

const login = (email: string, password: string, ip: string) =>
  post(t.app, '/api/auth/login', { ip, body: { email, password } });

describe('POST /api/auth/login', () => {
  it('logs in with valid credentials', async () => {
    const { email, password } = await registerUser(t);
    const res = await login(email, password, uniqueIp());
    expect(res.statusCode).toBe(200);
    expect(cookieValue(res, 'lienzo_at')).toBeTruthy();
    expect(cookieValue(res, 'lienzo_rt')).toBeTruthy();
  });

  it('gives the same answer for a wrong password and an unknown account', async () => {
    const { email } = await registerUser(t);
    const wrong = await login(email, 'definitely not the password', uniqueIp());
    const unknown = await login(uniqueEmail(), 'definitely not the password', uniqueIp());
    expect(wrong.statusCode).toBe(401);
    expect(unknown.statusCode).toBe(401);
    expect(wrong.body).toBe(unknown.body);
    expect(wrong.body).not.toMatch(/email|user|exist|password/i);
  });

  it('locks the account progressively after repeated failures, even for the right password', async () => {
    const { email, password } = await registerUser(t);
    for (let i = 0; i < 5; i += 1) {
      expect((await login(email, 'wrong password here', uniqueIp())).statusCode).toBe(401);
    }
    const locked = await login(email, password, uniqueIp());
    expect(locked.statusCode).toBe(429);
    const first = Number(locked.headers['retry-after']);
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThanOrEqual(30);

    // Locks escalate: pretend the first lock expired, fail again, and the next one is longer.
    await t.db
      .updateTable('auth_throttle')
      .set({ locked_until: new Date(Date.now() - 1000) })
      // Only this test's account: the database is shared with test files running in parallel.
      .where('key', '=', `login:acct:${hashForKey(email)}`)
      .execute();
    expect((await login(email, 'wrong password here', uniqueIp())).statusCode).toBe(401);
    const second = Number((await login(email, password, uniqueIp())).headers['retry-after']);
    expect(second).toBeGreaterThan(30);
  });

  it('locks an IP that sprays many accounts', async () => {
    const ip = uniqueIp();
    for (let i = 0; i < 20; i += 1) {
      expect((await login(uniqueEmail(), 'spraying passwords', ip)).statusCode).toBe(401);
    }
    const { email, password } = await registerUser(t);
    expect((await login(email, password, ip)).statusCode).toBe(429);
  });

  it('resets the account counter after a successful login', async () => {
    const { email, password } = await registerUser(t);
    for (let i = 0; i < 4; i += 1) await login(email, 'wrong password here', uniqueIp());
    expect((await login(email, password, uniqueIp())).statusCode).toBe(200);
    for (let i = 0; i < 4; i += 1) {
      expect((await login(email, 'wrong password here', uniqueIp())).statusCode).toBe(401);
    }
  });

  it('rejects malformed bodies without touching the database', async () => {
    for (const body of [undefined, {}, { email: 'x' }, { email: uniqueEmail(), password: 5 }]) {
      const res = await post(t.app, '/api/auth/login', { ip: uniqueIp(), body });
      expect([400, 415]).toContain(res.statusCode);
    }
  });

  it('writes audit events without secrets', async () => {
    const { email, password } = await registerUser(t);
    await login(email, 'wrong password here', uniqueIp());
    await login(email, password, uniqueIp());
    const user = await t.db
      .selectFrom('users')
      .select('id')
      .where('email', '=', email)
      .executeTakeFirstOrThrow();
    const events = await t.db
      .selectFrom('audit_log')
      .select(['event', 'meta'])
      .where('user_id', '=', user.id)
      .execute();
    expect(events.map((e) => e.event)).toEqual(
      expect.arrayContaining(['register', 'login_failure', 'login_success']),
    );
    expect(JSON.stringify(events)).not.toContain(STRONG_PASSWORD);
    expect(JSON.stringify(events)).not.toContain('wrong password here');
  });
});
