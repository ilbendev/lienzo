import { describe, expect, it } from 'vitest';
import { makeEditor } from './harness.js';
import { Renderer } from './renderer.js';

/** A recording stand-in for CanvasRenderingContext2D: every method call is logged. */
function fakeContext() {
  const calls: { name: string; args: unknown[] }[] = [];
  const target: Record<string, unknown> = {};
  const ctx = new Proxy(target, {
    get(_t, prop: string) {
      if (prop === 'measureText') return (s: string) => ({ width: s.length * 7 });
      return (...args: unknown[]) => {
        calls.push({ name: prop, args });
      };
    },
    set() {
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, calls };
}

const peer = (cursor: { x: number; y: number } | null, name = 'Beto') => ({
  id: 'aaaaaaaaaaaaaaaa',
  userId: '3f6c1b0e-5a2d-4d8e-9c1a-0b7f2d4e6a11',
  name,
  color: '#e03131',
  cursor,
});

describe('Renderer', () => {
  it('draws remote cursors and their names as text', () => {
    const e = makeEditor();
    const { ctx, calls } = fakeContext();
    new Renderer(ctx).render(e.controller, 800, 600, 1, [
      peer({ x: 100, y: 100 }, '<img src=x onerror=alert(1)>'),
    ]);
    const texts = calls.filter((c) => c.name === 'fillText').map((c) => c.args[0]);
    expect(texts).toEqual(['<img src=x onerror=alert(1)>']);
  });

  it('skips peers without a cursor or outside the view', () => {
    const e = makeEditor();
    const { ctx, calls } = fakeContext();
    new Renderer(ctx).render(e.controller, 800, 600, 1, [peer(null), peer({ x: 9000, y: 9000 })]);
    expect(calls.some((c) => c.name === 'fillText')).toBe(false);
  });

  it('draws only objects inside the viewport', () => {
    const e = makeEditor();
    e.actions.create({ type: 'rect', x: 10, y: 10, w: 50, h: 50 });
    e.actions.create({ type: 'rect', x: 50_000, y: 50_000, w: 50, h: 50 });
    const { ctx } = fakeContext();
    const r = new Renderer(ctx);
    r.render(e.controller, 800, 600, 1);
    expect(r.lastStats).toMatchObject({ drawn: 1, total: 2 });
  });

  it('paints sticky-note text with fillText', () => {
    const e = makeEditor();
    const id = e.actions.create({ type: 'sticky', x: 0, y: 0, w: 160, h: 160 }) ?? '';
    e.actions.setText(id, '<b>hi</b>');
    const { ctx, calls } = fakeContext();
    new Renderer(ctx).render(e.controller, 800, 600, 1);
    expect(calls.filter((c) => c.name === 'fillText').map((c) => c.args[0])).toEqual(['<b>hi</b>']);
  });
});
