import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { makeApp, newActor, seedBoard, send, type Actor, type TestApp } from './helpers.js';
import { connect, listen, until, TestClient } from './ws-helpers.js';

let t: TestApp;
let url: string;
let owner: Actor, viewer: Actor, outsider: Actor;
const open: TestClient[] = [];
const track = (c: TestClient): TestClient => {
  open.push(c);
  return c;
};

beforeAll(async () => {
  t = await makeApp({}, { flushMs: 20, messageBurst: 400, messagesPerSecond: 200 });
  url = await listen(t);
  [owner, viewer, outsider] = await Promise.all([newActor(t), newActor(t), newActor(t)]);
});
afterEach(() => {
  for (const c of open.splice(0)) c.close();
});
afterAll(async () => {
  await t.close();
});

const board = () => seedBoard(t, owner, [{ actor: viewer, role: 'viewer' }]);
const ana = { color: '#e03131', cursor: { x: 5, y: 6 } } as const;
const states = (c: TestClient) => c.presence.filter((p) => p.t === 'state');

describe('presence relay', () => {
  it('shows each client to the others, stamped with the server-side identity', async () => {
    const boardId = await board();
    const a = track(await connect(t, url, owner, boardId));
    const b = track(await connect(t, url, viewer, boardId));
    a.announce(ana);
    await until(() => states(b).length === 1);
    const peer = states(b)[0];
    expect(peer?.t === 'state' && peer.peer).toMatchObject({
      userId: owner.id,
      color: '#e03131',
      cursor: { x: 5, y: 6 },
    });
    // A client never receives its own presence back.
    expect(states(a)).toHaveLength(0);
  });

  it('gives late joiners a snapshot of who is already there', async () => {
    const boardId = await board();
    const a = track(await connect(t, url, owner, boardId));
    a.announce(ana);
    await new Promise((r) => setTimeout(r, 60));
    const b = track(await connect(t, url, viewer, boardId));
    await until(() => b.presence.some((p) => p.t === 'snapshot'));
    const snap = b.presence.find((p) => p.t === 'snapshot');
    expect(snap?.t === 'snapshot' && snap.peers).toHaveLength(1);
  });

  it('announces departures', async () => {
    const boardId = await board();
    const a = track(await connect(t, url, owner, boardId));
    const b = track(await connect(t, url, viewer, boardId));
    a.announce(ana);
    await until(() => states(b).length === 1);
    a.close();
    await until(() => b.presence.some((p) => p.t === 'leave'));
  });

  it('lets viewers show their cursor, and keeps boards apart', async () => {
    const boardId = await board();
    const other = await seedBoard(t, outsider, []);
    const a = track(await connect(t, url, owner, boardId));
    const v = track(await connect(t, url, viewer, boardId));
    const o = track(await connect(t, url, outsider, other));
    v.announce({ color: '#2f9e44', cursor: null });
    await until(() => states(a).length === 1);
    await new Promise((r) => setTimeout(r, 80));
    expect(o.presence.filter((p) => p.t === 'state')).toHaveLength(0);
  });

  it('uses the account name, not anything the client sends', async () => {
    const boardId = await board();
    const a = track(await connect(t, url, owner, boardId));
    const b = track(await connect(t, url, viewer, boardId));
    a.announce(ana);
    await until(() => states(b).length === 1);
    const first = states(b)[0];
    const row = await t.db
      .selectFrom('users')
      .select('display_name')
      .where('id', '=', owner.id)
      .executeTakeFirstOrThrow();
    expect(first?.t === 'state' && first.peer.name).toBe(row.display_name.trim().slice(0, 40));
  });
});

describe('presence validation', () => {
  it.each([
    ['colour outside the palette', { color: '#abcdef', cursor: null }],
    ['css injection colour', { color: 'red; x:y', cursor: null }],
    ['cursor out of range', { color: '#e03131', cursor: { x: 1e12, y: 0 } }],
    ['spoofed identity', { color: '#e03131', cursor: null, userId: 'x' }],
    ['spoofed name', { color: '#e03131', cursor: null, name: 'Admin' }],
    ['string coordinates', { color: '#e03131', cursor: { x: '1', y: '2' } }],
  ])('closes the connection on %s', async (_label, payload) => {
    const boardId = await board();
    const a = track(await connect(t, url, owner, boardId));
    const b = track(await connect(t, url, viewer, boardId));
    a.announce(payload as never);
    expect((await a.waitClosed()).code).toBe(1007);
    expect(states(b)).toHaveLength(0);
  });

  it('closes on garbage and oversized presence frames', async () => {
    const boardId = await board();
    const a = track(await connect(t, url, owner, boardId));
    a.raw(Uint8Array.from([1, 3, 0x7b, 0x7b, 0x7b]));
    expect((await a.waitClosed()).code).toBe(1007);
    const b = track(await connect(t, url, owner, boardId));
    const big = new TextEncoder().encode(
      JSON.stringify({ color: '#e03131', cursor: null, pad: 'x'.repeat(600) }),
    );
    b.raw(Uint8Array.from([1, ...varuint(big.length), ...big]));
    expect((await b.waitClosed()).code).toBe(1007);
  });

  it('does not let a revoked member keep a presence on the board', async () => {
    const boardId = await board();
    const a = track(await connect(t, url, owner, boardId));
    const v = track(await connect(t, url, viewer, boardId));
    v.announce(ana);
    await until(() => states(a).length === 1);
    const res = await send(t.app, 'DELETE', `/api/boards/${boardId}/members/${viewer.id}`, {
      cookies: owner.cookies,
    });
    expect(res.statusCode).toBe(204);
    await until(() => a.presence.some((p) => p.t === 'leave'));
  });
});

function varuint(n: number): number[] {
  const out: number[] = [];
  let v = n;
  while (v > 127) {
    out.push((v & 127) | 128);
    v >>>= 7;
  }
  out.push(v);
  return out;
}
