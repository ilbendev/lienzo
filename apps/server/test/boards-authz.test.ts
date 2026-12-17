import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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
let owner: Actor, editor: Actor, viewer: Actor, outsider: Actor, other: Actor;
beforeAll(async () => {
  t = await makeApp();
  [owner, editor, viewer, outsider, other] = await Promise.all([
    newActor(t),
    newActor(t),
    newActor(t),
    newActor(t),
    newActor(t),
  ]);
});
afterAll(async () => {
  await t.close();
});

type ActorName = 'owner' | 'editor' | 'viewer' | 'outsider' | 'anonymous';
const ACTORS: ActorName[] = ['owner', 'editor', 'viewer', 'outsider', 'anonymous'];

interface Fixture {
  boardId: string;
  inviteId: string;
}
const fresh = async (): Promise<Fixture> => {
  const boardId = await seedBoard(t, owner, [
    { actor: editor, role: 'editor' },
    { actor: viewer, role: 'viewer' },
    { actor: other, role: 'editor' },
  ]);
  const invite = await seedInvite(t, boardId, owner);
  return { boardId, inviteId: invite.id };
};

interface Row {
  name: string;
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  url: (f: Fixture) => string;
  body?: unknown;
  expected: Record<ActorName, number>;
}
const E = (o: number, e: number, v: number, x: number, a: number): Row['expected'] => ({
  owner: o,
  editor: e,
  viewer: v,
  outsider: x,
  anonymous: a,
});

// Role x endpoint x expected status. Non-members get 404 (existence is not revealed).
const MATRIX: Row[] = [
  {
    name: 'read board',
    method: 'GET',
    url: (f) => `/api/boards/${f.boardId}`,
    expected: E(200, 200, 200, 404, 401),
  },
  {
    name: 'rename board',
    method: 'PATCH',
    url: (f) => `/api/boards/${f.boardId}`,
    body: { name: 'New' },
    expected: E(200, 403, 403, 404, 401),
  },
  {
    name: 'delete board',
    method: 'DELETE',
    url: (f) => `/api/boards/${f.boardId}`,
    expected: E(204, 403, 403, 404, 401),
  },
  {
    name: 'list members',
    method: 'GET',
    url: (f) => `/api/boards/${f.boardId}/members`,
    expected: E(200, 200, 200, 404, 401),
  },
  {
    name: 'change a role',
    method: 'PATCH',
    url: (f) => `/api/boards/${f.boardId}/members/${viewer.id}`,
    body: { role: 'editor' },
    expected: E(204, 403, 403, 404, 401),
  },
  {
    name: 'remove another member',
    method: 'DELETE',
    url: (f) => `/api/boards/${f.boardId}/members/${other.id}`,
    expected: E(204, 403, 403, 404, 401),
  },
  {
    name: 'leave the board',
    method: 'DELETE',
    url: () => '',
    expected: E(409, 204, 204, 404, 401),
  },
  {
    name: 'create invite',
    method: 'POST',
    url: (f) => `/api/boards/${f.boardId}/invites`,
    body: { role: 'viewer' },
    expected: E(201, 403, 403, 404, 401),
  },
  {
    name: 'list invites',
    method: 'GET',
    url: (f) => `/api/boards/${f.boardId}/invites`,
    expected: E(200, 403, 403, 404, 401),
  },
  {
    name: 'revoke invite',
    method: 'DELETE',
    url: (f) => `/api/boards/${f.boardId}/invites/${f.inviteId}`,
    expected: E(204, 403, 403, 404, 401),
  },
];

const actors = (): Record<ActorName, Actor | undefined> => ({
  owner,
  editor,
  viewer,
  outsider,
  anonymous: undefined,
});

describe('authorization matrix over HTTP (role x endpoint)', () => {
  for (const row of MATRIX) {
    for (const name of ACTORS) {
      it(`${row.name}: ${name} -> ${String(row.expected[name])}`, async () => {
        const f = await fresh();
        const actor = actors()[name];
        // "leave" targets the caller itself, so its URL depends on the actor.
        const url =
          row.name === 'leave the board'
            ? `/api/boards/${f.boardId}/members/${actor?.id ?? randomUUID()}`
            : row.url(f);
        const res = await send(t.app, row.method, url, {
          ip: uniqueIp(),
          cookies: actor?.cookies ?? {},
          ...(row.body === undefined ? {} : { body: row.body }),
        });
        expect(res.statusCode).toBe(row.expected[name]);
      });
    }
  }

  it('creating and listing boards requires authentication', async () => {
    expect((await send(t.app, 'POST', '/api/boards', { body: { name: 'x' } })).statusCode).toBe(
      401,
    );
    expect((await send(t.app, 'GET', '/api/boards')).statusCode).toBe(401);
  });
});

describe('IDOR and enumeration resistance', () => {
  it('answers identically for a board that exists and one that does not', async () => {
    const f = await fresh();
    const foreign = await send(t.app, 'GET', `/api/boards/${f.boardId}`, {
      cookies: outsider.cookies,
    });
    const missing = await send(t.app, 'GET', `/api/boards/${randomUUID()}`, {
      cookies: outsider.cookies,
    });
    const garbage = await send(t.app, 'GET', '/api/boards/not-a-uuid', {
      cookies: outsider.cookies,
    });
    for (const res of [foreign, missing, garbage]) expect(res.statusCode).toBe(404);
    expect(foreign.body).toBe(missing.body);
    expect(foreign.body).toBe(garbage.body);
  });

  it('does not let a member of board A touch members or invites of board B through A', async () => {
    const a = await fresh();
    const b = await fresh();
    // `outsider` owns board A only.
    const ownA = await seedBoard(t, outsider);
    const inviteB = b.inviteId;
    const revoke = await send(t.app, 'DELETE', `/api/boards/${ownA}/invites/${inviteB}`, {
      cookies: outsider.cookies,
    });
    expect(revoke.statusCode).toBe(404);
    const stillActive = await t.db
      .selectFrom('board_invites')
      .select('revoked_at')
      .where('id', '=', inviteB)
      .executeTakeFirstOrThrow();
    expect(stillActive.revoked_at).toBeNull();

    const patch = await send(t.app, 'PATCH', `/api/boards/${ownA}/members/${viewer.id}`, {
      cookies: outsider.cookies,
      body: { role: 'editor' },
    });
    expect(patch.statusCode).toBe(404);
    const roleNow = await t.db
      .selectFrom('board_members')
      .select('role')
      .where('board_id', '=', b.boardId)
      .where('user_id', '=', viewer.id)
      .executeTakeFirstOrThrow();
    expect(roleNow.role).toBe('viewer');
    expect(a.boardId).not.toBe(b.boardId);
  });

  it('only shows member emails to the owner', async () => {
    const f = await fresh();
    const asOwner = await send(t.app, 'GET', `/api/boards/${f.boardId}/members`, {
      cookies: owner.cookies,
    });
    const asViewer = await send(t.app, 'GET', `/api/boards/${f.boardId}/members`, {
      cookies: viewer.cookies,
    });
    expect(asOwner.body).toContain(editor.email);
    expect(asViewer.body).not.toContain('@');
  });
});

describe('board lifecycle and invariants', () => {
  it('creates, lists, renames and deletes a board as its owner', async () => {
    const me = await newActor(t);
    const created = await send(t.app, 'POST', '/api/boards', {
      cookies: me.cookies,
      body: { name: '  Sprint  ' },
    });
    expect(created.statusCode).toBe(201);
    const { board } = created.json<{ board: { id: string; name: string; role: string } }>();
    expect(board).toMatchObject({ name: 'Sprint', role: 'owner' });
    const list = await send(t.app, 'GET', '/api/boards', { cookies: me.cookies });
    expect(list.json<{ boards: unknown[] }>().boards).toHaveLength(1);
    expect(
      (await send(t.app, 'DELETE', `/api/boards/${board.id}`, { cookies: me.cookies })).statusCode,
    ).toBe(204);
    expect(
      (await send(t.app, 'GET', `/api/boards/${board.id}`, { cookies: me.cookies })).statusCode,
    ).toBe(404);
  });

  it('rejects invalid names and unknown fields', async () => {
    const me = await newActor(t);
    for (const body of [
      { name: '' },
      { name: 'x'.repeat(101) },
      { name: 'ok', role: 'owner' },
      {},
    ]) {
      expect(
        (await send(t.app, 'POST', '/api/boards', { cookies: me.cookies, body })).statusCode,
      ).toBe(400);
    }
  });

  it('caps the number of boards one user can own', async () => {
    const me = await newActor(t);
    const rows = Array.from({ length: 50 }, () => ({ name: 'bulk' }));
    const boards = await t.db.insertInto('boards').values(rows).returning('id').execute();
    await t.db
      .insertInto('board_members')
      .values(boards.map((b) => ({ board_id: b.id, user_id: me.id, role: 'owner' })))
      .execute();
    const res = await send(t.app, 'POST', '/api/boards', {
      cookies: me.cookies,
      body: { name: 'one too many' },
    });
    expect(res.statusCode).toBe(409);
  });

  it('never lets anyone become, demote or remove the owner', async () => {
    const f = await fresh();
    const toOwner = await send(t.app, 'PATCH', `/api/boards/${f.boardId}/members/${viewer.id}`, {
      cookies: owner.cookies,
      body: { role: 'owner' },
    });
    expect(toOwner.statusCode).toBe(400);
    const demote = await send(t.app, 'PATCH', `/api/boards/${f.boardId}/members/${owner.id}`, {
      cookies: owner.cookies,
      body: { role: 'viewer' },
    });
    expect(demote.statusCode).toBe(409);
    const remove = await send(t.app, 'DELETE', `/api/boards/${f.boardId}/members/${owner.id}`, {
      cookies: editor.cookies,
    });
    expect(remove.statusCode).toBe(403);
    await expect(
      t.db
        .insertInto('board_members')
        .values({ board_id: f.boardId, user_id: outsider.id, role: 'owner' })
        .execute(),
    ).rejects.toThrow(/duplicate key|unique/i);
  });

  it('applies a role change immediately', async () => {
    const f = await fresh();
    expect(
      (
        await send(t.app, 'PATCH', `/api/boards/${f.boardId}`, {
          cookies: viewer.cookies,
          body: { name: 'x' },
        })
      ).statusCode,
    ).toBe(403);
    await send(t.app, 'PATCH', `/api/boards/${f.boardId}/members/${viewer.id}`, {
      cookies: owner.cookies,
      body: { role: 'editor' },
    });
    const after = await send(t.app, 'GET', `/api/boards/${f.boardId}`, { cookies: viewer.cookies });
    expect(after.json<{ board: { role: string } }>().board.role).toBe('editor');
  });

  it('a removed member loses access at once', async () => {
    const f = await fresh();
    await send(t.app, 'DELETE', `/api/boards/${f.boardId}/members/${editor.id}`, {
      cookies: owner.cookies,
    });
    expect(
      (await send(t.app, 'GET', `/api/boards/${f.boardId}`, { cookies: editor.cookies }))
        .statusCode,
    ).toBe(404);
  });
});
