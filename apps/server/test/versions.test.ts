import { randomUUID } from 'node:crypto';
import { LIMITS } from '@lienzo/shared';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { makeApp, newActor, seedBoard, send, type Actor, type TestApp } from './helpers.js';
import { connect, listen, until, TestClient } from './ws-helpers.js';

let t: TestApp;
let url: string;
let owner: Actor, editor: Actor, viewer: Actor, outsider: Actor;
const open: TestClient[] = [];
const track = (c: TestClient): TestClient => {
  open.push(c);
  return c;
};

beforeAll(async () => {
  t = await makeApp({}, { flushMs: 20, autoVersionGapSeconds: 0 });
  url = await listen(t);
  [owner, editor, viewer, outsider] = await Promise.all([
    newActor(t),
    newActor(t),
    newActor(t),
    newActor(t),
  ]);
});
afterEach(() => {
  for (const c of open.splice(0)) c.close();
});
afterAll(async () => {
  await t.close();
});

const board = () =>
  seedBoard(t, owner, [
    { actor: editor, role: 'editor' },
    { actor: viewer, role: 'viewer' },
  ]);

const validObject = (id: string, x = 0): Record<string, unknown> => ({
  id,
  type: 'rect',
  x,
  y: 0,
  w: 10,
  h: 10,
  rotation: 0,
  z: 1,
  stroke: '#1e1e1e',
  fill: null,
  strokeWidth: 2,
  text: '',
  fontSize: 16,
  group: null,
  points: [],
});
const addObject = (c: TestClient, id: string, x = 0): void => {
  c.objects.set(id, new Y.Map(Object.entries(validObject(id, x))));
};
const ids = (c: TestClient): string[] => [...c.objects.keys()].sort();

const api = (actor: Actor, method: 'GET' | 'POST' | 'DELETE', path: string, body?: unknown) =>
  send(t.app, method, path, { cookies: actor.cookies, ...(body === undefined ? {} : { body }) });
const create = (actor: Actor, boardId: string, label = 'Versión') =>
  api(actor, 'POST', `/api/boards/${boardId}/versions`, { label });
const list = async (boardId: string) =>
  (await api(owner, 'GET', `/api/boards/${boardId}/versions`)).json<{
    versions: { id: string; label: string; auto: boolean; objectCount: number }[];
  }>().versions;

describe('versions: authorization', () => {
  it('lets members read, editors and owners create, only owners restore and delete', async () => {
    const boardId = await board();
    const c = track(await connect(t, url, owner, boardId));
    addObject(c, randomUUID());
    await until(async () => (await create(owner, boardId, 'v1')).statusCode === 201 && true);
    expect((await create(editor, boardId, 'v2')).statusCode).toBe(201);
    expect((await create(viewer, boardId, 'v3')).statusCode).toBe(403);
    const versions = await list(boardId);
    const id = versions[0]?.id ?? '';
    for (const actor of [editor, viewer]) {
      expect((await api(actor, 'GET', `/api/boards/${boardId}/versions`)).statusCode).toBe(200);
      expect(
        (await api(actor, 'POST', `/api/boards/${boardId}/versions/${id}/restore`)).statusCode,
      ).toBe(403);
      expect((await api(actor, 'DELETE', `/api/boards/${boardId}/versions/${id}`)).statusCode).toBe(
        403,
      );
    }
    expect(
      (await api(owner, 'POST', `/api/boards/${boardId}/versions/${id}/restore`)).statusCode,
    ).toBe(204);
    expect((await api(owner, 'DELETE', `/api/boards/${boardId}/versions/${id}`)).statusCode).toBe(
      204,
    );
  });

  it('answers 404 to non-members and for malformed or foreign ids (no probing, no IDOR)', async () => {
    const boardId = await board();
    const other = await seedBoard(t, outsider);
    await connect(t, url, outsider, other).then(track);
    expect((await create(owner, boardId, 'mine')).statusCode).toBe(201);
    const mine = (await list(boardId))[0]?.id ?? '';
    for (const [method, path] of [
      ['GET', `/api/boards/${boardId}/versions`],
      ['POST', `/api/boards/${boardId}/versions`],
      ['POST', `/api/boards/${boardId}/versions/${mine}/restore`],
      ['DELETE', `/api/boards/${boardId}/versions/${mine}`],
    ] as const) {
      expect((await api(outsider, method, path, { label: 'x' })).statusCode).toBe(404);
    }
    // The outsider owns another board, but may not use a version id that belongs to this one.
    expect(
      (await api(outsider, 'POST', `/api/boards/${other}/versions/${mine}/restore`)).statusCode,
    ).toBe(404);
    expect(
      (await api(outsider, 'DELETE', `/api/boards/${other}/versions/${mine}`)).statusCode,
    ).toBe(404);
    expect(
      (await api(owner, 'POST', `/api/boards/${boardId}/versions/not-a-uuid/restore`)).statusCode,
    ).toBe(404);
    expect((await list(boardId)).some((v) => v.id === mine)).toBe(true);
  });

  it('records create, restore and delete in the audit log, without content', async () => {
    const boardId = await board();
    await create(owner, boardId, 'auditada');
    const id = (await list(boardId))[0]?.id ?? '';
    await api(owner, 'POST', `/api/boards/${boardId}/versions/${id}/restore`);
    await api(owner, 'DELETE', `/api/boards/${boardId}/versions/${id}`);
    const rows = await t.db
      .selectFrom('audit_log')
      .select(['event', 'meta'])
      .where('user_id', '=', owner.id)
      .where('event', 'like', 'version_%')
      .execute();
    const mine = rows.filter((r) => JSON.stringify(r.meta).includes(boardId));
    expect(mine.map((r) => r.event).sort()).toEqual([
      'version_created',
      'version_deleted',
      'version_restored',
    ]);
    expect(JSON.stringify(mine)).not.toContain('auditada');
  });

  it('rejects bad labels', async () => {
    const boardId = await board();
    for (const body of [{}, { label: '' }, { label: 'x'.repeat(81) }, { label: 'ok', extra: 1 }]) {
      const res = await api(owner, 'POST', `/api/boards/${boardId}/versions`, body);
      expect(res.statusCode).toBe(400);
    }
  });
});

describe('versions: restore', () => {
  it('rewinds the board for everyone connected, and the rewind itself can be undone', async () => {
    const boardId = await board();
    const a = track(await connect(t, url, owner, boardId));
    const b = track(await connect(t, url, viewer, boardId));
    const [one, two, three] = [randomUUID(), randomUUID(), randomUUID()];
    addObject(a, one);
    addObject(a, two);
    await until(() => ids(b).length === 2);
    expect((await create(owner, boardId, 'dos objetos')).statusCode).toBe(201);

    a.objects.delete(one);
    addObject(a, three);
    await until(() => ids(b).join() === [two, three].sort().join());

    const target = (await list(boardId)).find((v) => v.label === 'dos objetos');
    const res = await api(
      owner,
      'POST',
      `/api/boards/${boardId}/versions/${target?.id ?? ''}/restore`,
    );
    expect(res.statusCode).toBe(204);
    await until(() => ids(a).join() === [one, two].sort().join());
    await until(() => ids(b).join() === [one, two].sort().join());

    // Restoring did not destroy the state it replaced.
    const before = (await list(boardId)).find((v) => v.label === 'Antes de restaurar');
    expect(before?.auto).toBe(true);
    expect(before?.objectCount).toBe(2);
    await api(owner, 'POST', `/api/boards/${boardId}/versions/${before?.id ?? ''}/restore`);
    await until(() => ids(b).join() === [two, three].sort().join());
  });

  it('restores a board nobody has open, and the result persists', async () => {
    const boardId = await board();
    const a = track(await connect(t, url, owner, boardId));
    const keep = randomUUID();
    addObject(a, keep, 5);
    await until(async () => (await create(owner, boardId, 'base')).statusCode === 201);
    addObject(a, randomUUID());
    await new Promise((r) => setTimeout(r, 80));
    a.close();
    await new Promise((r) => setTimeout(r, 150));

    const target = (await list(boardId)).find((v) => v.label === 'base');
    expect(
      (await api(owner, 'POST', `/api/boards/${boardId}/versions/${target?.id ?? ''}/restore`))
        .statusCode,
    ).toBe(204);
    await new Promise((r) => setTimeout(r, 150));

    const fresh = track(await connect(t, url, owner, boardId));
    await until(() => ids(fresh).length > 0);
    expect(ids(fresh)).toEqual([keep]);
    expect((fresh.objects.get(keep) as Y.Map<unknown>).get('x')).toBe(5);
  });

  it('never stores invalid objects in a snapshot', async () => {
    const boardId = await board();
    const a = track(await connect(t, url, owner, boardId));
    addObject(a, randomUUID());
    a.objects.set(
      'junk',
      new Y.Map(Object.entries({ id: 'junk', type: 'script', x: 0, y: 0, w: 1, h: 1 })),
    );
    a.objects.set(randomUUID(), 'a string');
    await until(async () => {
      await new Promise((r) => setTimeout(r, 40));
      return (await create(owner, boardId, 'limpia')).statusCode === 201;
    });
    const v = (await list(boardId)).find((x) => x.label === 'limpia');
    expect(v?.objectCount).toBe(1);
  });
});

describe('versions: limits and automatic snapshots', () => {
  it('stops at the limit when every version is named, and prunes automatic ones first', async () => {
    const boardId = await board();
    for (let i = 0; i < LIMITS.versionsPerBoard; i += 1) {
      expect((await create(owner, boardId, `v${String(i)}`)).statusCode).toBe(201);
    }
    expect((await create(owner, boardId, 'one too many')).statusCode).toBe(409);
    expect(await list(boardId)).toHaveLength(LIMITS.versionsPerBoard);

    // Replace the oldest with an automatic one: now there is room by pruning it.
    await t.db
      .updateTable('board_versions')
      .set({ auto: true })
      .where('board_id', '=', boardId)
      .where('label', '=', 'v0')
      .execute();
    expect((await create(owner, boardId, 'fits now')).statusCode).toBe(201);
    const labels = (await list(boardId)).map((v) => v.label);
    expect(labels).not.toContain('v0');
    expect(labels).toContain('fits now');
  });

  it('keeps an automatic snapshot when the last person leaves a changed board', async () => {
    const boardId = await board();
    const a = track(await connect(t, url, owner, boardId));
    addObject(a, randomUUID());
    await new Promise((r) => setTimeout(r, 80));
    a.close();
    await until(
      async () => (await list(boardId)).some((v) => v.auto && v.label === 'Automática'),
      6000,
    );
  });

  it('does not snapshot a board that nobody changed', async () => {
    const boardId = await board();
    const a = track(await connect(t, url, owner, boardId));
    await new Promise((r) => setTimeout(r, 60));
    a.close();
    await new Promise((r) => setTimeout(r, 300));
    expect(await list(boardId)).toHaveLength(0);
  });

  it('removes versions with the board', async () => {
    const boardId = await board();
    await create(owner, boardId, 'x');
    expect((await api(owner, 'DELETE', `/api/boards/${boardId}`)).statusCode).toBe(204);
    const rows = await t.db
      .selectFrom('board_versions')
      .select('id')
      .where('board_id', '=', boardId)
      .execute();
    expect(rows).toHaveLength(0);
  });
});

describe('reconnection', () => {
  it('merges edits made while offline with edits made by others in the meantime', async () => {
    const boardId = await board();
    const a = track(await connect(t, url, owner, boardId));
    const b = track(await connect(t, url, editor, boardId));
    const shared = randomUUID();
    addObject(a, shared);
    await until(() => ids(b).length === 1);

    // A loses the connection but keeps editing locally; B keeps working.
    const offlineDoc = a.doc;
    a.close();
    await a.waitClosed();
    const offlineOnly = randomUUID();
    const edited = new Y.Map(Object.entries(validObject(offlineOnly, 7)));
    offlineDoc.getMap('objects').set(offlineOnly, edited);
    (offlineDoc.getMap('objects').get(shared) as Y.Map<unknown>).set('x', 99);
    const meanwhile = randomUUID();
    addObject(b, meanwhile);

    // A comes back with the same document; the handshake exchanges what each side missed.
    const back = new TestClient(url, { doc: offlineDoc });
    track(back);
    await back.opened();
    back.hello(await (await import('./ws-helpers.js')).ticketFor(t, owner, boardId));
    await back.waitReady();

    const expected = [shared, offlineOnly, meanwhile].sort();
    await until(() => ids(back).join() === expected.join());
    await until(() => ids(b).join() === expected.join());
    expect((b.objects.get(shared) as Y.Map<unknown>).get('x')).toBe(99);
  });

  it('keeps the document across a server-side close of every connection', async () => {
    const boardId = await board();
    const a = track(await connect(t, url, owner, boardId));
    const id = randomUUID();
    addObject(a, id);
    await new Promise((r) => setTimeout(r, 80));
    a.close();
    await new Promise((r) => setTimeout(r, 200));
    const again = track(await connect(t, url, owner, boardId));
    await until(() => ids(again).length === 1);
    expect(ids(again)).toEqual([id]);
  });
});
