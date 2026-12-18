import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { makeApp, newActor, seedBoard, type Actor, type TestApp } from './helpers.js';
import { connect, listen, until, type TestClient } from './ws-helpers.js';

const CLIENTS = Number(process.env['LOAD_CLIENTS'] ?? 20);
const SECONDS = Number(process.env['LOAD_SECONDS'] ?? 10);
const EDITS_PER_SECOND = 10; // roughly what dragging an object produces
const P95_BUDGET_MS = 150;

let t: TestApp;
let url: string;

beforeAll(async () => {
  // Production limits, except the per-IP connection cap: every simulated client shares 127.0.0.1.
  t = await makeApp({}, { connectionsPerIp: CLIENTS + 10 });
  url = await listen(t);
});
afterAll(async () => {
  await t.close();
});

const percentile = (sorted: number[], q: number): number =>
  sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))] ?? 0;

describe('load: many people editing one board', () => {
  it(`keeps p95 end-to-end latency under ${String(P95_BUDGET_MS)} ms with ${String(CLIENTS)} clients`, async () => {
    const actors: Actor[] = [];
    for (let i = 0; i < CLIENTS; i += 1) actors.push(await newActor(t));
    const [owner, ...rest] = actors as [Actor, ...Actor[]];
    const boardId = await seedBoard(
      t,
      owner,
      rest.map((actor) => ({ actor, role: 'editor' as const })),
    );
    const clients: TestClient[] = [];
    for (const actor of actors) clients.push(await connect(t, url, actor, boardId));

    // Everyone owns one object; wait until all of them are visible everywhere.
    const mine = clients.map((client) => {
      const id = randomUUID();
      const map = new Y.Map<unknown>();
      map.set('id', id);
      map.set('ts', 0);
      client.objects.set(id, map);
      return map;
    });
    await until(() => clients.every((c) => c.objects.size === CLIENTS), 15_000);

    const latencies: number[] = [];
    let sent = 0;
    for (const client of clients) {
      client.objects.observeDeep((events, tr) => {
        if (tr.origin !== 'remote') return;
        const now = performance.now();
        for (const event of events) {
          if (event instanceof Y.YMapEvent && event.keysChanged.has('ts')) {
            const ts: unknown = event.target.get('ts');
            if (typeof ts === 'number' && ts > 0) latencies.push(now - ts);
          }
        }
      });
    }

    const stop = performance.now() + SECONDS * 1000;
    await Promise.all(
      clients.map(async (client, i) => {
        const map = mine[i];
        if (!map) return;
        await new Promise((resolve) => setTimeout(resolve, Math.random() * 100));
        while (performance.now() < stop) {
          client.doc.transact(() => {
            map.set('ts', performance.now());
          });
          sent += 1;
          await new Promise((resolve) => setTimeout(resolve, 1000 / EDITS_PER_SECOND));
        }
      }),
    );
    await new Promise((resolve) => setTimeout(resolve, 500));

    const expected = sent * (CLIENTS - 1);
    const sorted = [...latencies].sort((a, b) => a - b);
    const result = {
      clients: CLIENTS,
      seconds: SECONDS,
      editsSent: sent,
      deliveriesExpected: expected,
      deliveriesReceived: latencies.length,
      deliveredPercent: Math.round((latencies.length / expected) * 1000) / 10,
      p50: Math.round(percentile(sorted, 0.5) * 10) / 10,
      p95: Math.round(percentile(sorted, 0.95) * 10) / 10,
      p99: Math.round(percentile(sorted, 0.99) * 10) / 10,
      max: Math.round((sorted.at(-1) ?? 0) * 10) / 10,
      rssMb: Math.round(process.memoryUsage().rss / 1048576),
    };
    // vitest swallows console output in this setup, so the numbers go to a file as well.
    writeFileSync(
      process.env['LOAD_OUT'] ?? 'load-result.json',
      `${JSON.stringify(result, null, 2)}\n`,
    );

    // Nobody was cut off by the rate limiter or the slow-consumer guard.
    expect(clients.filter((c) => c.closed !== null)).toHaveLength(0);
    // Coalescing may merge two edits of one client into one delivery, never lose the last one.
    expect(result.deliveredPercent).toBeGreaterThan(90);
    expect(result.p95).toBeLessThan(P95_BUDGET_MS);
    for (const c of clients) c.close();
  });
});
