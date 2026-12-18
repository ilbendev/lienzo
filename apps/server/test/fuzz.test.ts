import { randomUUID } from 'node:crypto';
import { encodeSyncStep1, encodeUpdate } from '@lienzo/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import {
  ORIGIN,
  makeApp,
  newActor,
  seedBoard,
  uniqueIp,
  type Actor,
  type TestApp,
} from './helpers.js';
import { TestClient, connect, listen, ticketFor, until } from './ws-helpers.js';

/** Deterministic generator: a failure can be replayed from the seed printed in the assertion message. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const SEED = Number(process.env['FUZZ_SEED'] ?? 20260101);

let t: TestApp;
let url: string;
let owner: Actor, editor: Actor;
let boardId: string;

beforeAll(async () => {
  t = await makeApp(
    {},
    {
      flushMs: 20,
      authTimeoutMs: 600,
      messageBurst: 1000,
      messagesPerSecond: 1000,
      connectionsPerUser: 50,
      maxLiveTicketsPerUser: 5000,
      connectionsPerIp: 500,
    },
  );
  url = await listen(t);
  [owner, editor] = await Promise.all([newActor(t), newActor(t)]);
  boardId = await seedBoard(t, owner, [{ actor: editor, role: 'editor' }]);
});
afterAll(async () => {
  await t.close();
});

const pick = <T>(r: () => number, items: readonly T[]): T =>
  items[Math.floor(r() * items.length)] as T;

/* ------------------------------ HTTP ------------------------------ */

function junk(r: () => number, depth = 0): unknown {
  const nested = (): unknown => (depth > 25 ? 1 : junk(r, depth + 1));
  const leaves: (() => unknown)[] = [
    () => null,
    () => true,
    () => 0,
    () => -1,
    () => 1e308,
    () => -1e308,
    () => 0.1 + 0.2,
    () => 2 ** 53,
    () => '',
    () => ' ',
    () => 'a'.repeat(Math.floor(r() * 6000)),
    () => '\u0000\u0001‮\ud800',
    () => '😀'.repeat(Math.floor(r() * 50)),
    () => "' OR 1=1; DROP TABLE users; --",
    () => '../../etc/passwd',
    () => '${7*7}{{7*7}}<script>alert(1)</script>',
    () => randomUUID(),
    () => 'x@example.com',
    () => '__proto__',
    () => [],
    () => ({}),
    () => ({ __proto__: { polluted: true } }),
    () =>
      JSON.parse('{"__proto__":{"polluted":true},"constructor":{"prototype":{"p":1}}}') as unknown,
    () => Array.from({ length: Math.floor(r() * 40) }, nested),
    () => ({ [pick(r, FIELDS)]: nested(), [pick(r, FIELDS)]: nested() }),
  ];
  return pick(r, leaves)();
}
const FIELDS = [
  'email',
  'password',
  'displayName',
  'name',
  'role',
  'label',
  'token',
  'expiresInHours',
  'id',
  'userId',
] as const;

function body(r: () => number): unknown {
  const shape = r();
  if (shape < 0.15) return junk(r);
  const out: Record<string, unknown> = {};
  for (const field of FIELDS) if (r() < 0.45) out[field] = junk(r);
  return out;
}

const badId = (r: () => number, real: string): string =>
  pick(r, [
    real,
    randomUUID(),
    'null',
    'undefined',
    '%00',
    '..',
    '%2e%2e%2f',
    "'%20OR%201=1--",
    'a'.repeat(500),
    '0'.repeat(36),
    '日本語',
    '-1',
    '1;select',
  ]);

describe('HTTP fuzzing: no input makes the API fail or leak internals', () => {
  it('survives thousands of hostile requests', async () => {
    const r = rng(SEED);
    const cookies = owner.cookies;
    const real = boardId;
    const routes: {
      method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
      path: () => string;
      auth: boolean;
    }[] = [
      { method: 'POST', path: () => '/api/auth/register', auth: false },
      { method: 'POST', path: () => '/api/auth/login', auth: false },
      { method: 'POST', path: () => '/api/boards', auth: true },
      { method: 'GET', path: () => `/api/boards/${badId(r, real)}`, auth: true },
      { method: 'PATCH', path: () => `/api/boards/${badId(r, real)}`, auth: true },
      { method: 'DELETE', path: () => `/api/boards/${badId(r, randomUUID())}`, auth: true },
      { method: 'GET', path: () => `/api/boards/${badId(r, real)}/members`, auth: true },
      {
        method: 'PATCH',
        path: () => `/api/boards/${badId(r, real)}/members/${badId(r, editor.id)}`,
        auth: true,
      },
      { method: 'POST', path: () => `/api/boards/${badId(r, real)}/invites`, auth: true },
      {
        method: 'DELETE',
        path: () => `/api/boards/${badId(r, real)}/invites/${badId(r, randomUUID())}`,
        auth: true,
      },
      { method: 'POST', path: () => '/api/invites/redeem', auth: true },
      { method: 'POST', path: () => `/api/boards/${badId(r, real)}/versions`, auth: true },
      {
        method: 'POST',
        path: () => `/api/boards/${badId(r, real)}/versions/${badId(r, randomUUID())}/restore`,
        auth: true,
      },
      {
        method: 'DELETE',
        path: () => `/api/boards/${badId(r, real)}/versions/${badId(r, randomUUID())}`,
        auth: true,
      },
      { method: 'POST', path: () => `/api/boards/${badId(r, real)}/ws-ticket`, auth: true },
      { method: 'POST', path: () => '/api/account/delete', auth: true },
    ];
    const bad: string[] = [];
    for (let i = 0; i < 1500; i += 1) {
      const route = pick(r, routes);
      const path = route.path();
      const raw = r() < 0.12;
      const payload = raw
        ? pick(r, ['{bad', '[', '"', 'null', '{"a":', '\u0000', '{"a":1}garbage'])
        : JSON.stringify(body(r));
      const res = await t.app.inject({
        method: route.method,
        url: path,
        headers: {
          origin: ORIGIN,
          'sec-fetch-site': 'same-origin',
          'x-requested-with': 'lienzo',
          'content-type':
            r() < 0.1
              ? pick(r, ['text/plain', 'application/x-www-form-urlencoded', 'application/xml'])
              : 'application/json',
        },
        ...(route.method === 'GET' || route.method === 'DELETE' ? {} : { payload }),
        cookies: route.auth ? cookies : {},
        remoteAddress: uniqueIp(),
      });
      const text = res.body;
      const leaked =
        /\bat .*\(.*:\d+:\d+\)|node_modules|syntax error at|pg_|relation "|stack/i.test(text);
      if (res.statusCode >= 500 || leaked) {
        bad.push(
          `#${String(i)} ${route.method} ${path.slice(0, 80)} -> ${String(res.statusCode)} ${text.slice(0, 120)}`,
        );
      }
      // A generic error body never echoes the offending input.
      if (res.statusCode >= 400 && text.length > 200)
        bad.push(
          `#${String(i)} ${String(res.statusCode)} ${route.method} ${path.slice(0, 40)} oversized: ${text.slice(0, 200)}`,
        );
    }
    expect(bad, `seed ${String(SEED)}`).toEqual([]);

    // Nothing the fuzzer sent damaged the owner's account or the board.
    const me = await t.app.inject({ method: 'GET', url: '/api/auth/me', cookies });
    expect(me.statusCode).toBe(200);
    const proto = ({} as Record<string, unknown>)['polluted'];
    expect(proto).toBeUndefined();
  }, 120_000);
});

/* ---------------------------- WebSocket ---------------------------- */

function validUpdate(r: () => number): Uint8Array {
  const doc = new Y.Doc();
  const m = new Y.Map<unknown>();
  m.set('id', randomUUID());
  m.set('x', r() * 100);
  doc.getMap('objects').set(randomUUID(), m);
  return Y.encodeStateAsUpdate(doc);
}

function mutate(r: () => number, input: Uint8Array): Uint8Array {
  const out = Uint8Array.from(input);
  const kind = r();
  if (kind < 0.4) {
    for (let i = 0; i < 1 + Math.floor(r() * 4); i += 1)
      out[Math.floor(r() * out.length)] = Math.floor(r() * 256);
    return out;
  }
  if (kind < 0.6) return out.subarray(0, Math.floor(r() * out.length));
  if (kind < 0.8)
    return Uint8Array.from([
      ...out,
      ...Array.from({ length: Math.floor(r() * 20) }, () => Math.floor(r() * 256)),
    ]);
  const at = Math.floor(r() * out.length);
  return Uint8Array.from([
    ...out.subarray(0, at),
    0xff,
    0xff,
    0xff,
    0xff,
    0x0f,
    ...out.subarray(at),
  ]);
}

function frame(r: () => number): Uint8Array | string {
  const kind = Math.floor(r() * 7);
  switch (kind) {
    case 0:
      return Uint8Array.from({ length: Math.floor(r() * 300) }, () => Math.floor(r() * 256));
    case 1:
      return mutate(r, encodeUpdate(validUpdate(r)));
    case 2:
      return mutate(r, encodeSyncStep1(Y.encodeStateVector(new Y.Doc())));
    case 3:
      return mutate(
        r,
        Uint8Array.from([1, 40, ...new TextEncoder().encode('{"color":"#e03131","cursor":null}')]),
      );
    case 4:
      return JSON.stringify(junk(r));
    case 5:
      return Uint8Array.from([
        pick(r, [0, 1, 2, 3, 255]),
        ...Array.from({ length: 6 }, () => Math.floor(r() * 256)),
      ]);
    default:
      return mutate(r, Uint8Array.from([0, 2, 0]));
  }
}

describe('WebSocket fuzzing: malformed traffic is rejected and never hurts other clients', () => {
  it('survives random, mutated and truncated frames while a bystander keeps working', async () => {
    const r = rng(SEED + 1);
    const bystander = await connect(t, url, owner, boardId);
    const bystanderObjects = bystander.objects;
    const log = t.logs;
    const closes: number[] = [];

    for (let i = 0; i < 400; i += 1) {
      const attacker = new TestClient(url);
      await attacker.opened();
      attacker.hello(await ticketFor(t, editor, boardId));
      await attacker.waitReady();
      const sends = 1 + Math.floor(r() * 3);
      for (let s = 0; s < sends; s += 1) attacker.raw(frame(r));
      await new Promise((resolve) => setTimeout(resolve, 4));
      if (attacker.closed) closes.push(attacker.closed.code);
      attacker.close();
    }
    // 1011 means an unhandled error inside the server, which is always a bug.
    expect(
      closes.filter((c) => c === 1011),
      `seed ${String(SEED)}`,
    ).toEqual([]);
    expect(closes.length).toBeGreaterThan(50);
    expect(log.join('')).not.toMatch(/websocket handler failed|unhandledRejection|uncaught/i);

    // The bystander is still connected and the document still works end to end.
    expect(bystander.closed).toBeNull();
    const probe = randomUUID();
    const writer = await connect(t, url, editor, boardId);
    await until(() => writer.objects.size >= 0);
    writer.objects.set(probe, new Y.Map(Object.entries({ id: probe })));
    await until(() => bystanderObjects.has(probe));
    writer.close();
    bystander.close();
  }, 120_000);

  it('survives garbage before authentication', async () => {
    const r = rng(SEED + 2);
    const codes: number[] = [];
    for (let i = 0; i < 150; i += 1) {
      const c = new TestClient(url);
      await c.opened();
      const choice = Math.floor(r() * 5);
      if (choice === 0)
        c.raw(Uint8Array.from({ length: 1 + Math.floor(r() * 300) }, () => Math.floor(r() * 256)));
      else if (choice === 1) c.raw(JSON.stringify({ ticket: 'a'.repeat(Math.floor(r() * 400)) }));
      else if (choice === 2) c.raw(JSON.stringify(junk(r)));
      else if (choice === 3) c.raw('{"ticket":');
      else
        c.raw(JSON.stringify({ ticket: randomUUID().replace(/-/g, '').padEnd(43, 'A'), extra: 1 }));
      codes.push((await c.waitClosed()).code);
    }
    expect(
      codes.every(
        (code) => code === 4401 || code === 1009 || code === 1007 || code === 1003 || code === 1008,
      ),
      `codes ${[...new Set(codes)].join()}`,
    ).toBe(true);
    // And a legitimate client still gets in afterwards.
    const ok = await connect(t, url, owner, boardId);
    expect(ok.role).toBe('owner');
    ok.close();
  }, 120_000);

  it('does not let a flood of connections starve legitimate users past the caps', async () => {
    const attackers: TestClient[] = [];
    for (let i = 0; i < 60; i += 1) attackers.push(new TestClient(url));
    await Promise.all(attackers.map((a) => a.opened().catch(() => undefined)));
    // All of them stay unauthenticated and are cut by the auth timeout, freeing their slots.
    await Promise.all(attackers.map((a) => a.waitClosed()));
    const ok = await connect(t, url, owner, boardId);
    expect(ok.role).toBe('owner');
    ok.close();
  }, 60_000);
});
