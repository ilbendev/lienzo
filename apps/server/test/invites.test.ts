import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashToken } from '../src/security/tokens.js';
import {
  makeApp,
  newActor,
  seedBoard,
  seedInvite,
  send,
  uniqueIp,
  type Actor,
  type TestApp,
} from './helpers.js';

let t: TestApp;
let owner: Actor;
beforeAll(async () => {
  t = await makeApp();
  owner = await newActor(t);
});
afterAll(async () => {
  await t.close();
});

const redeem = (actor: Actor | undefined, token: string, ip = uniqueIp()) =>
  send(t.app, 'POST', '/api/invites/redeem', {
    ip,
    cookies: actor?.cookies ?? {},
    body: { token },
  });

describe('invite lifecycle', () => {
  it('creates an invite whose token is shown once and stored only as a hash', async () => {
    const boardId = await seedBoard(t, owner);
    const res = await send(t.app, 'POST', `/api/boards/${boardId}/invites`, {
      cookies: owner.cookies,
      body: { role: 'editor', expiresInHours: 2 },
    });
    expect(res.statusCode).toBe(201);
    const { token, invite } = res.json<{
      token: string;
      invite: { id: string; role: string; expiresAt: string };
    }>();
    expect(Buffer.from(token, 'base64url').length).toBeGreaterThanOrEqual(16); // >= 128 bits
    const row = await t.db
      .selectFrom('board_invites')
      .selectAll()
      .where('id', '=', invite.id)
      .executeTakeFirstOrThrow();
    expect(row.token_hash.equals(hashToken(token))).toBe(true);
    expect(JSON.stringify(row)).not.toContain(token);
    const listing = await send(t.app, 'GET', `/api/boards/${boardId}/invites`, {
      cookies: owner.cookies,
    });
    expect(listing.body).not.toContain(token);
    const ttl = new Date(invite.expiresAt).getTime() - Date.now();
    expect(ttl).toBeGreaterThan(3_000_000);
    expect(ttl).toBeLessThanOrEqual(2 * 3_600_000);
  });

  it('refuses to mint owner invites, bad expiries or unknown fields', async () => {
    const boardId = await seedBoard(t, owner);
    for (const body of [
      { role: 'owner' },
      { role: 'admin' },
      { role: 'viewer', expiresInHours: 0 },
      { role: 'viewer', expiresInHours: 9999 },
      { role: 'viewer', extra: 1 },
    ]) {
      const res = await send(t.app, 'POST', `/api/boards/${boardId}/invites`, {
        cookies: owner.cookies,
        body,
      });
      expect(res.statusCode, JSON.stringify(body)).toBe(400);
    }
  });

  it('limits active invites per board', async () => {
    const boardId = await seedBoard(t, owner);
    for (let i = 0; i < 20; i += 1) await seedInvite(t, boardId, owner);
    const res = await send(t.app, 'POST', `/api/boards/${boardId}/invites`, {
      cookies: owner.cookies,
      body: { role: 'viewer' },
    });
    expect(res.statusCode).toBe(409);
  });
});

describe('redeeming', () => {
  it('joins with exactly the role of the invite and records the audit event', async () => {
    const boardId = await seedBoard(t, owner);
    const { token } = await seedInvite(t, boardId, owner, { role: 'viewer' });
    const guest = await newActor(t);
    const res = await redeem(guest, token);
    expect(res.statusCode).toBe(200);
    expect(res.json<{ board: { role: string } }>().board.role).toBe('viewer');
    const events = await t.db
      .selectFrom('audit_log')
      .select('event')
      .where('user_id', '=', guest.id)
      .execute();
    expect(events.map((e) => e.event)).toContain('invite_redeemed');
    // A viewer cannot write: the role really is enforced afterwards.
    const rename = await send(t.app, 'PATCH', `/api/boards/${boardId}`, {
      cookies: guest.cookies,
      body: { name: 'x' },
    });
    expect(rename.statusCode).toBe(403);
  });

  it('works for several people until it expires', async () => {
    const boardId = await seedBoard(t, owner);
    const { token } = await seedInvite(t, boardId, owner);
    for (let i = 0; i < 3; i += 1)
      expect((await redeem(await newActor(t), token)).statusCode).toBe(200);
  });

  it('never changes the role of someone who is already a member', async () => {
    const boardId = await seedBoard(t, owner);
    const { token } = await seedInvite(t, boardId, owner, { role: 'viewer' });
    const res = await redeem(owner, token);
    expect(res.json<{ board: { role: string } }>().board.role).toBe('owner');
    const editor = await newActor(t);
    const ed = await seedBoard(t, owner, [{ actor: editor, role: 'editor' }]);
    const low = await seedInvite(t, ed, owner, { role: 'viewer' });
    expect((await redeem(editor, low.token)).json<{ board: { role: string } }>().board.role).toBe(
      'editor',
    );
  });

  it.each([
    ['expired', { expiresAt: new Date(Date.now() - 1000) }],
    ['revoked', { revoked: true }],
  ])('rejects an %s invite with a generic error', async (_label, options) => {
    const boardId = await seedBoard(t, owner);
    const { token } = await seedInvite(t, boardId, owner, options);
    const res = await redeem(await newActor(t), token);
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: 'invite_invalid' });
  });

  it('stops working once revoked through the API', async () => {
    const boardId = await seedBoard(t, owner);
    const { token, id } = await seedInvite(t, boardId, owner);
    expect(
      (
        await send(t.app, 'DELETE', `/api/boards/${boardId}/invites/${id}`, {
          cookies: owner.cookies,
        })
      ).statusCode,
    ).toBe(204);
    expect((await redeem(await newActor(t), token)).statusCode).toBe(404);
  });

  it('dies with the board', async () => {
    const boardId = await seedBoard(t, owner);
    const { token } = await seedInvite(t, boardId, owner);
    await send(t.app, 'DELETE', `/api/boards/${boardId}`, { cookies: owner.cookies });
    expect((await redeem(await newActor(t), token)).statusCode).toBe(404);
  });

  it('requires authentication and a well-formed token', async () => {
    const boardId = await seedBoard(t, owner);
    const { token } = await seedInvite(t, boardId, owner);
    expect((await redeem(undefined, token)).statusCode).toBe(401);
    const guest = await newActor(t);
    for (const bad of ['short', 'x'.repeat(44), `${token.slice(0, 42)}!`, '']) {
      expect((await redeem(guest, bad)).statusCode).toBe(400);
    }
  });

  it('throttles guessing from one IP', async () => {
    const guest = await newActor(t);
    const ip = uniqueIp();
    const wrong = 'A'.repeat(43);
    for (let i = 0; i < 10; i += 1) expect((await redeem(guest, wrong, ip)).statusCode).toBe(404);
    const blocked = await redeem(guest, wrong, ip);
    expect(blocked.statusCode).toBe(429);
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    // Even a valid token is refused while the IP is locked.
    const boardId = await seedBoard(t, owner);
    const { token } = await seedInvite(t, boardId, owner);
    expect((await redeem(guest, token, ip)).statusCode).toBe(429);
  });

  it('refuses to exceed the member limit', async () => {
    const boardId = await seedBoard(t, owner);
    const { token } = await seedInvite(t, boardId, owner);
    const users = await t.db
      .insertInto('users')
      .values(
        Array.from({ length: 99 }, (_, i) => ({
          email: `bulk-${boardId}-${String(i)}@example.com`,
          display_name: 'Bulk',
          password_hash: 'x',
        })),
      )
      .returning('id')
      .execute();
    await t.db
      .insertInto('board_members')
      .values(users.map((u) => ({ board_id: boardId, user_id: u.id, role: 'viewer' })))
      .execute();
    expect((await redeem(await newActor(t), token)).statusCode).toBe(409);
  });
});
