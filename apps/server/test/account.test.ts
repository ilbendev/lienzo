import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeApp, newActor, seedBoard, send, uniqueIp, type TestApp } from './helpers.js';

let t: TestApp;
beforeAll(async () => {
  t = await makeApp();
});
afterAll(async () => {
  await t.close();
});

describe('data export', () => {
  it('returns the caller data only, and never hashes or tokens', async () => {
    const me = await newActor(t);
    const stranger = await newActor(t);
    const boardId = await seedBoard(t, me);
    await seedBoard(t, stranger);
    const res = await send(t.app, 'GET', '/api/account/export', { cookies: me.cookies });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-disposition']).toContain('attachment');
    const data = res.json<{
      user: { email: string };
      boards: { id: string }[];
      securityEvents: { event: string }[];
    }>();
    expect(data.user.email).toBe(me.email);
    expect(data.boards.map((b) => b.id)).toEqual([boardId]);
    expect(data.securityEvents.map((e) => e.event)).toContain('register');
    expect(res.body).not.toContain(stranger.email);
    expect(res.body).not.toMatch(/argon2|token_hash|password/i);
  });

  it('requires authentication', async () => {
    expect((await send(t.app, 'GET', '/api/account/export')).statusCode).toBe(401);
  });
});

describe('account deletion', () => {
  it('needs the right password, and a wrong one deletes nothing', async () => {
    const me = await newActor(t);
    const res = await send(t.app, 'POST', '/api/account/delete', {
      cookies: me.cookies,
      body: { password: 'not my password at all' },
    });
    expect(res.statusCode).toBe(401);
    expect((await send(t.app, 'GET', '/api/auth/me', { cookies: me.cookies })).statusCode).toBe(
      200,
    );
  });

  it('throttles password guessing through the deletion endpoint', async () => {
    const me = await newActor(t);
    for (let i = 0; i < 5; i += 1) {
      await send(t.app, 'POST', '/api/account/delete', {
        cookies: me.cookies,
        body: { password: 'wrong wrong wrong' },
      });
    }
    const res = await send(t.app, 'POST', '/api/account/delete', {
      cookies: me.cookies,
      body: { password: me.password },
    });
    expect(res.statusCode).toBe(429);
  });

  it('erases the user, owned boards, memberships and sessions, but keeps other boards', async () => {
    const me = await newActor(t);
    const friend = await newActor(t);
    const mine = await seedBoard(t, me, [{ actor: friend, role: 'editor' }]);
    const theirs = await seedBoard(t, friend, [{ actor: me, role: 'viewer' }]);

    const res = await send(t.app, 'POST', '/api/account/delete', {
      ip: uniqueIp(),
      cookies: me.cookies,
      body: { password: me.password },
    });
    expect(res.statusCode).toBe(204);
    expect(res.cookies.every((c) => c.value === '')).toBe(true);

    const user = await t.db.selectFrom('users').select('id').where('id', '=', me.id).execute();
    expect(user).toHaveLength(0);
    expect(
      await t.db.selectFrom('boards').select('id').where('id', '=', mine).execute(),
    ).toHaveLength(0);
    expect(
      await t.db.selectFrom('boards').select('id').where('id', '=', theirs).execute(),
    ).toHaveLength(1);
    expect(
      await t.db
        .selectFrom('board_members')
        .select('user_id')
        .where('user_id', '=', me.id)
        .execute(),
    ).toHaveLength(0);
    expect(
      await t.db.selectFrom('refresh_tokens').select('id').where('user_id', '=', me.id).execute(),
    ).toHaveLength(0);

    // The old session is dead immediately, for REST and for refresh.
    expect(
      (await send(t.app, 'GET', `/api/boards/${theirs}`, { cookies: me.cookies })).statusCode,
    ).toBe(401);
    expect(
      (
        await send(t.app, 'POST', '/api/auth/refresh', {
          cookies: { lienzo_rt: me.cookies['lienzo_rt'] ?? '' },
        })
      ).statusCode,
    ).toBe(401);
    const login = await send(t.app, 'POST', '/api/auth/login', {
      ip: uniqueIp(),
      body: { email: me.email, password: me.password },
    });
    expect(login.statusCode).toBe(401);
    const audit = await t.db
      .selectFrom('audit_log')
      .select('event')
      .where('user_id', '=', me.id)
      .where('event', '=', 'account_deleted')
      .execute();
    expect(audit).toHaveLength(1);
  });
});
