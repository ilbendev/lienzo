import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { makeApp, newActor, send, seedBoard, type Actor, type TestApp } from './helpers.js';
import { connect, listen, ticketFor, until, TestClient } from './ws-helpers.js';

let t: TestApp;
let url: string;
let owner: Actor, editor: Actor, viewer: Actor, outsider: Actor;
const open: TestClient[] = [];
const track = (c: TestClient): TestClient => {
  open.push(c);
  return c;
};

beforeAll(async () => {
  t = await makeApp({}, { flushMs: 20, revalidateMs: 200, compactEveryUpdates: 3 });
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
const put = (c: TestClient, key: string, value: unknown) => c.objects.set(key, value);

describe('ticketing over HTTPS', () => {
  it('issues tickets to members only', async () => {
    const boardId = await board();
    expect(
      (await send(t.app, 'POST', `/api/boards/${boardId}/ws-ticket`, { cookies: owner.cookies }))
        .statusCode,
    ).toBe(200);
    expect(
      (await send(t.app, 'POST', `/api/boards/${boardId}/ws-ticket`, { cookies: viewer.cookies }))
        .statusCode,
    ).toBe(200);
    expect(
      (await send(t.app, 'POST', `/api/boards/${boardId}/ws-ticket`, { cookies: outsider.cookies }))
        .statusCode,
    ).toBe(404);
    expect((await send(t.app, 'POST', `/api/boards/${boardId}/ws-ticket`)).statusCode).toBe(401);
  });

  it('stores only a hash of the ticket', async () => {
    const boardId = await board();
    const ticket = await ticketFor(t, owner, boardId);
    const rows = await t.db
      .selectFrom('ws_tickets')
      .selectAll()
      .where('board_id', '=', boardId)
      .execute();
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toContain(ticket);
  });
});

describe('synchronisation', () => {
  it('propagates edits between two editors in both directions', async () => {
    const boardId = await board();
    const a = track(await connect(t, url, owner, boardId));
    const b = track(await connect(t, url, editor, boardId));
    put(a, 'r1', { x: 10 });
    await until(() => b.objects.get('r1') !== undefined);
    put(b, 'r2', { x: 20 });
    await until(() => a.objects.get('r2') !== undefined);
    expect(a.objects.toJSON()).toEqual(b.objects.toJSON());
  });

  it('gives a late joiner the full state', async () => {
    const boardId = await board();
    const a = track(await connect(t, url, owner, boardId));
    for (let i = 0; i < 20; i += 1) put(a, `o${String(i)}`, { i });
    const late = track(await connect(t, url, viewer, boardId));
    await until(() => late.objects.size === 20);
  });

  it('persists to PostgreSQL and survives every client leaving', async () => {
    const boardId = await board();
    const a = track(await connect(t, url, owner, boardId));
    put(a, 'keep', { v: 'persisted' });
    await until(async () => {
      const stored = await t.db
        .selectFrom('ydoc_updates')
        .select('id')
        .where('board_id', '=', boardId)
        .execute();
      const state = await t.db
        .selectFrom('ydoc_state')
        .select('board_id')
        .where('board_id', '=', boardId)
        .execute();
      return stored.length + state.length > 0;
    });
    a.close();
    await until(() => t.app.server.listening);
    await new Promise((resolve) => setTimeout(resolve, 300));
    const b = track(await connect(t, url, editor, boardId));
    await until(() => b.objects.get('keep') !== undefined);
    expect(b.objects.get('keep')).toEqual({ v: 'persisted' });
  });

  it('merges changes made offline when the client comes back', async () => {
    const boardId = await board();
    const a = track(await connect(t, url, owner, boardId));
    const b = track(await connect(t, url, editor, boardId));
    put(a, 'shared', { n: 1 });
    await until(() => b.objects.get('shared') !== undefined);

    // B loses its connection but keeps editing locally; A keeps editing too.
    b.close();
    await b.waitClosed();
    put(b, 'offline-b', { by: 'b' });
    put(a, 'online-a', { by: 'a' });

    // B reconnects with the same local document and a fresh ticket.
    const back = new TestClient(url);
    Y.applyUpdate(back.doc, Y.encodeStateAsUpdate(b.doc), 'remote');
    track(back);
    await back.opened();
    back.hello(await ticketFor(t, editor, boardId));
    await back.waitReady();
    await until(
      () => back.objects.get('online-a') !== undefined && a.objects.get('offline-b') !== undefined,
    );
    expect(a.objects.toJSON()).toEqual(back.objects.toJSON());
    expect(Object.keys(a.objects.toJSON()).sort()).toEqual(['offline-b', 'online-a', 'shared']);
  });

  it('compacts stored updates into a single state without losing data', async () => {
    const boardId = await board();
    const a = track(await connect(t, url, owner, boardId));
    for (let i = 0; i < 8; i += 1) {
      put(a, `k${String(i)}`, { i });
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    put(a, 'k0', undefined);
    a.objects.delete('k1');
    await until(async () => {
      const state = await t.db
        .selectFrom('ydoc_state')
        .select('board_id')
        .where('board_id', '=', boardId)
        .executeTakeFirst();
      return state !== undefined;
    });
    a.close();
    await new Promise((resolve) => setTimeout(resolve, 400));
    const updates = await t.db
      .selectFrom('ydoc_updates')
      .select('id')
      .where('board_id', '=', boardId)
      .execute();
    expect(updates.length).toBeLessThanOrEqual(1);
    const fresh = track(await connect(t, url, owner, boardId));
    await until(() => fresh.objects.size >= 6);
    expect(fresh.objects.has('k1')).toBe(false);
    expect(fresh.objects.has('k7')).toBe(true);
  });
});

describe('roles enforced by the server', () => {
  it('drops writes from a viewer, tells it so, and audits it once', async () => {
    const boardId = await board();
    const a = track(await connect(t, url, owner, boardId));
    const v = track(await connect(t, url, viewer, boardId));
    expect(v.role).toBe('viewer');
    put(v, 'sneaky', { evil: true });
    await until(() => v.texts.some((m) => m['code'] === 'read_only'));
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(a.objects.has('sneaky')).toBe(false);
    put(v, 'again', {});
    await new Promise((resolve) => setTimeout(resolve, 100));
    const events = await t.db
      .selectFrom('audit_log')
      .select('event')
      .where('user_id', '=', viewer.id)
      .where('event', '=', 'ws_write_denied')
      .execute();
    expect(events).toHaveLength(1);
    const stored = await t.db
      .selectFrom('ydoc_updates')
      .select('id')
      .where('board_id', '=', boardId)
      .execute();
    expect(stored).toHaveLength(0);
    // A viewer still receives live updates.
    put(a, 'visible', { ok: 1 });
    await until(() => v.objects.get('visible') !== undefined);
  });

  it('applies a role downgrade to a live connection at once', async () => {
    const boardId = await board();
    const a = track(await connect(t, url, owner, boardId));
    const e = track(await connect(t, url, editor, boardId));
    put(e, 'before', { n: 1 });
    await until(() => a.objects.has('before'));
    await send(t.app, 'PATCH', `/api/boards/${boardId}/members/${editor.id}`, {
      cookies: owner.cookies,
      body: { role: 'viewer' },
    });
    await until(() => e.role === 'viewer');
    put(e, 'after', { n: 2 });
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect(a.objects.has('after')).toBe(false);
  });

  it('disconnects a removed member immediately', async () => {
    const boardId = await board();
    const e = track(await connect(t, url, editor, boardId));
    await send(t.app, 'DELETE', `/api/boards/${boardId}/members/${editor.id}`, {
      cookies: owner.cookies,
    });
    expect((await e.waitClosed()).code).toBe(4403);
  });

  it('disconnects a revoked member within the periodic check even without an API call', async () => {
    const boardId = await board();
    const e = track(await connect(t, url, editor, boardId));
    const start = Date.now();
    await t.db
      .deleteFrom('board_members')
      .where('board_id', '=', boardId)
      .where('user_id', '=', editor.id)
      .execute();
    expect((await e.waitClosed()).code).toBe(4403);
    expect(Date.now() - start).toBeLessThan(2000);
  });

  it('disconnects everyone when the board is deleted', async () => {
    const boardId = await board();
    const a = track(await connect(t, url, owner, boardId));
    const v = track(await connect(t, url, viewer, boardId));
    await send(t.app, 'DELETE', `/api/boards/${boardId}`, { cookies: owner.cookies });
    expect((await a.waitClosed()).code).toBe(4403);
    expect((await v.waitClosed()).code).toBe(4403);
  });
});
