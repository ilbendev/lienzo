import { encodeSyncStep1, encodeUpdate } from '@lienzo/shared';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { makeApp, newActor, seedBoard, type Actor, type TestApp } from './helpers.js';
import { connect, listen, ticketFor, until, TestClient } from './ws-helpers.js';

let t: TestApp;
let url: string;
let owner: Actor, viewer: Actor, editor: Actor;
const open: TestClient[] = [];
const track = (c: TestClient): TestClient => {
  open.push(c);
  return c;
};

beforeAll(async () => {
  t = await makeApp(
    {},
    {
      authTimeoutMs: 400,
      maxMessageBytes: 4096,
      maxDocBytes: 20_000,
      maxObjects: 5,
      messagesPerSecond: 5,
      messageBurst: 12,
      connectionsPerUser: 3,
      connectionsPerIp: 40,
      maxViolations: 3,
      heartbeatMs: 150,
      idleTimeoutMs: 1500,
      flushMs: 20,
    },
  );
  url = await listen(t);
  [owner, viewer, editor] = await Promise.all([newActor(t), newActor(t), newActor(t)]);
});
afterEach(() => {
  for (const c of open.splice(0)) c.close();
});
afterAll(async () => {
  await t.close();
});

const board = () =>
  seedBoard(t, owner, [
    { actor: viewer, role: 'viewer' },
    { actor: editor, role: 'editor' },
  ]);
const closeCode = async (c: TestClient) => (await c.waitClosed()).code;

describe('handshake', () => {
  it.each([
    ['no Origin header', null],
    ['foreign Origin', 'https://evil.example'],
    ['lookalike Origin', 'http://localhost:5173.evil.example'],
  ])('rejects the upgrade with %s', async (_label, origin) => {
    const c = track(new TestClient(url, { origin }));
    await until(() => c.rejectedStatus !== null || c.closed !== null);
    expect(c.rejectedStatus).toBe(403);
  });

  it('answers 404 for any other path', async () => {
    const c = track(new TestClient(url.replace('/ws', '/other')));
    await until(() => c.rejectedStatus !== null || c.closed !== null);
    expect(c.rejectedStatus).toBe(404);
  });

  it('closes a socket that never authenticates', async () => {
    const c = track(new TestClient(url));
    await c.opened();
    expect(await closeCode(c)).toBe(4401);
  });

  it('refuses a ticket that is reused', async () => {
    const boardId = await board();
    const ticket = await ticketFor(t, owner, boardId);
    const first = track(new TestClient(url));
    await first.opened();
    first.hello(ticket);
    await first.waitReady();
    const second = track(new TestClient(url));
    await second.opened();
    second.hello(ticket);
    expect(await closeCode(second)).toBe(4401);
  });

  it('refuses an expired ticket', async () => {
    const boardId = await board();
    const ticket = await ticketFor(t, owner, boardId);
    await t.db
      .updateTable('ws_tickets')
      .set({ expires_at: new Date(Date.now() - 1000) })
      .where('board_id', '=', boardId)
      .execute();
    const c = track(new TestClient(url));
    await c.opened();
    c.hello(ticket);
    expect(await closeCode(c)).toBe(4401);
  });

  it.each([
    ['garbage text', 'not json'],
    ['wrong shape', JSON.stringify({ ticket: 5 })],
    ['extra fields', JSON.stringify({ ticket: 'A'.repeat(43), admin: true })],
    ['unknown ticket', JSON.stringify({ ticket: 'A'.repeat(43) })],
    ['oversized hello', JSON.stringify({ ticket: 'A'.repeat(500) })],
    ['binary hello', new Uint8Array([1, 2, 3])],
  ])('closes on a bad hello: %s', async (_label, payload) => {
    const c = track(new TestClient(url));
    await c.opened();
    c.raw(payload);
    expect(await closeCode(c)).toBe(4401);
  });

  it('does not let a removed member use a ticket they already hold', async () => {
    const boardId = await board();
    const ticket = await ticketFor(t, editor, boardId);
    await t.db
      .deleteFrom('board_members')
      .where('board_id', '=', boardId)
      .where('user_id', '=', editor.id)
      .execute();
    const c = track(new TestClient(url));
    await c.opened();
    c.hello(ticket);
    expect(await closeCode(c)).toBe(4403);
  });

  it('caps connections per user', async () => {
    const boardId = await board();
    for (let i = 0; i < 3; i += 1) track(await connect(t, url, owner, boardId));
    const extra = track(new TestClient(url));
    await extra.opened();
    extra.hello(await ticketFor(t, owner, boardId));
    expect(await closeCode(extra)).toBe(4429);
  });
});

describe('message abuse after login', () => {
  const ready = async () => track(await connect(t, url, owner, await board()));

  it.each([
    ['random bytes', new Uint8Array([255, 255, 255, 255, 255])],
    ['unknown message type', new Uint8Array([9])],
    ['truncated frame', new Uint8Array([0, 2, 50, 1])],
  ])('closes with 1007 on %s', async (_label, bytes) => {
    const c = await ready();
    c.raw(bytes);
    expect(await closeCode(c)).toBe(1007);
  });

  it('closes with 1007 on a well-framed but invalid Yjs update', async () => {
    const c = await ready();
    c.raw(encodeUpdate(new Uint8Array([200, 200, 200, 1, 2, 3])));
    expect(await closeCode(c)).toBe(1007);
  });

  it('closes with 1007 on an invalid state vector', async () => {
    const c = await ready();
    c.raw(encodeSyncStep1(new Uint8Array([250, 250, 250])));
    expect(await closeCode(c)).toBe(1007);
  });

  it('rejects an update that depends on state the server never saw', async () => {
    const c = await ready();
    const scratch = new Y.Doc();
    scratch.getMap('objects').set('a', 1);
    const updates: Uint8Array[] = [];
    scratch.on('update', (u: Uint8Array) => updates.push(u));
    scratch.getMap('objects').set('b', 2);
    scratch.getMap('objects').set('c', 3);
    c.raw(encodeUpdate(updates[1] as Uint8Array));
    expect(await closeCode(c)).toBe(1007);
  });

  it('rejects text frames after login', async () => {
    const c = await ready();
    c.raw('hello');
    expect(await closeCode(c)).toBe(1003);
  });

  it('closes with 1009 on a frame above the size limit', async () => {
    const c = await ready();
    c.raw(new Uint8Array(5000));
    expect(await closeCode(c)).toBe(1009);
  });

  it('closes with 1008 when the message rate is exceeded', async () => {
    const c = await ready();
    for (let i = 0; i < 40; i += 1) c.raw(encodeSyncStep1(Y.encodeStateVector(new Y.Doc())));
    expect(await closeCode(c)).toBe(1008);
  });

  it('closes with 1009 when the document would exceed its size cap', async () => {
    const c = await ready();
    for (let i = 0; i < 12 && c.closed === null; i += 1) {
      c.objects.set(`big${String(i)}`, 'x'.repeat(3500));
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    expect(await closeCode(c)).toBe(1009);
  });

  it('enforces the object limit and undoes the excess', async () => {
    const boardId = await board();
    const watcher = track(await connect(t, url, owner, boardId));
    const writer = track(await connect(t, url, editor, boardId));
    writer.doc.transact(() => {
      for (let i = 0; i < 9; i += 1) writer.objects.set(`o${String(i)}`, { i });
    });
    expect(await closeCode(writer)).toBe(1008);
    await until(() => watcher.objects.size <= 5);
    expect(watcher.objects.size).toBe(0);
    const fresh = track(await connect(t, url, owner, boardId));
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(fresh.objects.size).toBe(0);
  });

  it('drops a read-only connection that keeps trying to write', async () => {
    const boardId = await board();
    const owner1 = track(await connect(t, url, owner, boardId));
    const v = track(await connect(t, url, viewer, boardId));
    for (let i = 0; i < 6 && v.closed === null; i += 1) {
      v.objects.set(`w${String(i)}`, i);
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
    expect(await closeCode(v)).toBe(1008);
    expect(owner1.objects.size).toBe(0);
  });
});

describe('liveness', () => {
  it('terminates a client that stops answering pings', async () => {
    const boardId = await board();
    const c = track(new TestClient(url, { autoPong: false }));
    await c.opened();
    c.hello(await ticketFor(t, owner, boardId));
    await c.waitReady();
    await c.waitClosed();
    expect(c.closed).not.toBeNull();
  });

  it('closes connections that stay idle', async () => {
    const boardId = await board();
    const c = track(await connect(t, url, owner, boardId));
    expect(await closeCode(c)).toBe(1008);
  });
});
