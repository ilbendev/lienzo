import { WS_PATH, encodeSyncStep1, encodeUpdate } from '@lienzo/shared';
import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import WebSocket from 'ws';
import * as Y from 'yjs';
import { apiPost, createBoardViaUi, objectCount, registerViaUi } from './helpers.js';
import { resetThrottle } from './reset.js';

test.beforeEach(() => {
  resetThrottle();
});

const OBJECTS = 2000;
// Frame budget for 60 fps is 16.7 ms; p95 is what a user perceives as "smooth".
const P95_BUDGET_MS = 20;

/** Seeds a board through the real WebSocket protocol, as a second client would. */
async function seed(wsUrl: string, ticket: string, count: number): Promise<void> {
  const doc = new Y.Doc();
  const objects = doc.getMap<unknown>('objects');
  const types = ['rect', 'ellipse', 'line', 'arrow', 'sticky', 'text'] as const;
  const cols = 50;
  doc.transact(() => {
    for (let i = 0; i < count; i += 1) {
      const id = randomUUID();
      const m = new Y.Map<unknown>();
      const props: Record<string, unknown> = {
        id,
        type: types[i % types.length],
        x: (i % cols) * 90,
        y: Math.floor(i / cols) * 70,
        w: 70,
        h: 50,
        rotation: (i % 7) * 0.1,
        z: i + 1,
        stroke: '#1e1e1e',
        fill: i % 3 === 0 ? '#ffd43b' : null,
        strokeWidth: 2,
        text: i % 6 >= 4 ? `Objeto ${String(i)}` : '',
        fontSize: 16,
        group: null,
        points: [],
      };
      for (const [k, v] of Object.entries(props)) m.set(k, v);
      objects.set(id, m);
    }
  });
  const ws = new WebSocket(wsUrl, { headers: { origin: 'http://localhost:5173' } });
  await new Promise<void>((resolve, reject) => {
    ws.on('error', reject);
    ws.on('open', () => {
      ws.send(JSON.stringify({ ticket }));
    });
    ws.on('message', (data, isBinary) => {
      if (!isBinary) {
        const msg = JSON.parse(Buffer.isBuffer(data) ? data.toString('utf8') : '{}') as {
          type: string;
        };
        if (msg.type === 'ready') {
          ws.send(encodeSyncStep1(Y.encodeStateVector(new Y.Doc())));
          ws.send(encodeUpdate(Y.encodeStateAsUpdate(doc)));
          setTimeout(() => {
            ws.close();
            resolve();
          }, 1500);
        }
        return;
      }
    });
  });
}

test(`pan and zoom stay smooth with ${String(OBJECTS)} objects`, async ({ browser, baseURL }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await registerViaUi(page, 'Rendimiento');
  const boardId = await createBoardViaUi(page, 'Carga');
  await expect(page.getByTestId('connection')).toHaveAttribute('data-status', 'online');

  const { ticket } = await apiPost<{ ticket: string }>(context, `/api/boards/${boardId}/ws-ticket`);
  const url = `${(baseURL ?? 'http://localhost:5173').replace('http', 'ws')}${WS_PATH}`;
  await seed(url, ticket, OBJECTS);
  await expect.poll(() => objectCount(page), { timeout: 20_000 }).toBe(OBJECTS);

  // Fit everything on screen, then pan and zoom continuously while recording frame intervals.
  const canvas = page.getByTestId('canvas');
  await canvas.focus();
  await page.keyboard.press('!');
  const box = await canvas.boundingBox();
  if (!box) throw new Error('no canvas');
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;

  await page.evaluate(() => {
    const w = window as unknown as { __frames: number[] };
    w.__frames = [];
    let last = performance.now();
    const tick = (now: number) => {
      w.__frames.push(now - last);
      last = now;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });

  await page.mouse.move(cx, cy);
  for (let i = 0; i < 40; i += 1) {
    await page.mouse.wheel(0, i % 2 === 0 ? -240 : 240);
    await page.waitForTimeout(16);
  }
  await page.keyboard.press('h');
  await page.mouse.down();
  for (let i = 0; i < 60; i += 1) {
    await page.mouse.move(cx + Math.sin(i / 6) * 200, cy + Math.cos(i / 6) * 120);
    await page.waitForTimeout(16);
  }
  await page.mouse.up();

  const frames = await page.evaluate(() =>
    (window as unknown as { __frames: number[] }).__frames.slice(2),
  );
  const sorted = [...frames].sort((a, b) => a - b);
  const p = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))] ?? 0;
  const mean = frames.reduce((a, b) => a + b, 0) / frames.length;
  console.log(
    `frames=${String(frames.length)} mean=${mean.toFixed(1)}ms p50=${p(0.5).toFixed(1)}ms p95=${p(0.95).toFixed(1)}ms max=${p(1).toFixed(1)}ms`,
  );
  expect(frames.length).toBeGreaterThan(60);
  expect(p(0.95)).toBeLessThan(P95_BUDGET_MS);
  await context.close();
});
