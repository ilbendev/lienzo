import { SignJWT } from 'jose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashToken } from '../src/security/tokens.js';
import { cookieValue, makeApp, post, registerUser, uniqueIp, type TestApp } from './helpers.js';

let t: TestApp;
beforeAll(async () => {
  t = await makeApp();
});
afterAll(async () => {
  await t.close();
});

const me = (cookies: Record<string, string>) =>
  t.app.inject({ method: 'GET', url: '/api/auth/me', cookies });
const refresh = (rt: string | undefined, ip = uniqueIp()) =>
  post(t.app, '/api/auth/refresh', { ip, cookies: rt ? { lienzo_rt: rt } : {} });

async function signedUp() {
  const { res } = await registerUser(t);
  return { at: cookieValue(res, 'lienzo_at') ?? '', rt: cookieValue(res, 'lienzo_rt') ?? '' };
}

describe('access token', () => {
  it('authenticates a valid cookie', async () => {
    const { at } = await signedUp();
    expect((await me({ lienzo_at: at })).statusCode).toBe(200);
  });

  it('rejects missing, tampered, wrong-key, expired and alg=none tokens', async () => {
    const { at } = await signedUp();
    expect((await me({})).statusCode).toBe(401);
    expect((await me({ lienzo_at: `${at.slice(0, -3)}abc` })).statusCode).toBe(401);

    const claims = { sub: '00000000-0000-4000-8000-000000000000' };
    const forge = (secret: string, exp: string) =>
      new SignJWT(claims)
        .setProtectedHeader({ alg: 'HS256' })
        .setIssuer('lienzo')
        .setAudience('lienzo-web')
        .setExpirationTime(exp)
        .sign(new TextEncoder().encode(secret));
    expect((await me({ lienzo_at: await forge('x'.repeat(48), '5m') })).statusCode).toBe(401);
    expect((await me({ lienzo_at: await forge(t.env.JWT_ACCESS_SECRET, '-1m') })).statusCode).toBe(
      401,
    );

    const b64 = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const none = `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ ...claims, iss: 'lienzo', aud: 'lienzo-web', exp: 9_999_999_999 })}.`;
    expect((await me({ lienzo_at: none })).statusCode).toBe(401);
  });
});

describe('refresh token rotation', () => {
  it('issues a new pair and invalidates the old refresh token', async () => {
    const { rt } = await signedUp();
    const res = await refresh(rt);
    expect(res.statusCode).toBe(204);
    const next = cookieValue(res, 'lienzo_rt');
    expect(next).toBeTruthy();
    expect(next).not.toBe(rt);
    expect(cookieValue(res, 'lienzo_at')).toBeTruthy();
  });

  it('detects reuse and revokes the whole family, including the legitimate new token', async () => {
    const { rt } = await signedUp();
    const rotated = cookieValue(await refresh(rt), 'lienzo_rt') ?? '';
    const replay = await refresh(rt);
    expect(replay.statusCode).toBe(401);
    expect((await refresh(rotated)).statusCode).toBe(401);
    const audit = await t.db
      .selectFrom('audit_log')
      .select('event')
      .where('event', '=', 'refresh_reuse_detected')
      .execute();
    expect(audit.length).toBeGreaterThan(0);
  });

  it('stores only a hash of the refresh token', async () => {
    const { rt } = await signedUp();
    const byHash = await t.db
      .selectFrom('refresh_tokens')
      .select('id')
      .where('token_hash', '=', hashToken(rt))
      .execute();
    expect(byHash).toHaveLength(1);
    const columns = await t.db
      .selectFrom('refresh_tokens')
      .selectAll()
      .where('token_hash', '=', hashToken(rt))
      .executeTakeFirstOrThrow();
    expect(JSON.stringify(columns)).not.toContain(rt);
  });

  it('rejects missing, garbage and expired tokens', async () => {
    expect((await refresh(undefined)).statusCode).toBe(401);
    expect((await refresh('garbage')).statusCode).toBe(401);
    const { rt } = await signedUp();
    await t.db
      .updateTable('refresh_tokens')
      .set({ expires_at: new Date(Date.now() - 1000) })
      .where('token_hash', '=', hashToken(rt))
      .execute();
    expect((await refresh(rt)).statusCode).toBe(401);
  });

  it('enforces the absolute lifetime of a token family', async () => {
    const { rt } = await signedUp();
    await t.db
      .updateTable('refresh_tokens')
      .set({ family_expires_at: new Date(Date.now() - 1000) })
      .where('token_hash', '=', hashToken(rt))
      .execute();
    expect((await refresh(rt)).statusCode).toBe(401);
  });
});

describe('POST /api/auth/logout', () => {
  it('revokes the family, clears cookies and is idempotent', async () => {
    const { rt } = await signedUp();
    const res = await post(t.app, '/api/auth/logout', { cookies: { lienzo_rt: rt } });
    expect(res.statusCode).toBe(204);
    expect(res.cookies.every((c) => c.value === '')).toBe(true);
    expect((await refresh(rt)).statusCode).toBe(401);
    expect((await post(t.app, '/api/auth/logout')).statusCode).toBe(204);
  });
});
