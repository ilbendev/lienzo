import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { wrapText } from './text-wrap.js';
import { link, makeEditor } from './harness.js';
import { screenToWorld } from './geometry.js';

const click = (e: ReturnType<typeof makeEditor>, x: number, y: number, shift = false) => {
  e.controller.pointerDown({ x, y, shift, button: 0 });
  e.controller.pointerUp();
};
const drag = (
  e: ReturnType<typeof makeEditor>,
  from: [number, number],
  to: [number, number],
  shift = false,
) => {
  e.controller.pointerDown({ x: from[0], y: from[1], shift, button: 0 });
  e.controller.pointerMove({ x: to[0], y: to[1], shift, button: 0 });
  e.controller.pointerUp();
};
const vp = { w: 800, h: 600 };
const key = (
  e: ReturnType<typeof makeEditor>,
  k: string,
  mods: { ctrl?: boolean; shift?: boolean } = {},
) => e.controller.keyDown({ key: k, ctrl: mods.ctrl ?? false, shift: mods.shift ?? false }, vp);

describe('scene', () => {
  it('ignores invalid, hostile and mismatched entries from the document', () => {
    const e = makeEditor();
    const good = e.actions.create({ type: 'rect', w: 10, h: 10 });
    e.objects.set(
      'bad-key',
      new Y.Map(Object.entries({ id: 'bad-key', type: 'rect', x: 0, y: 0, w: 1, h: 1 })),
    );
    e.objects.set(
      '11111111-1111-4111-8111-111111111111',
      new Y.Map(
        Object.entries({
          id: '22222222-2222-4222-8222-222222222222',
          type: 'rect',
          x: 0,
          y: 0,
          w: 1,
          h: 1,
        }),
      ),
    );
    e.objects.set('33333333-3333-4333-8333-333333333333', {
      id: '33333333-3333-4333-8333-333333333333',
      type: 'script',
      x: 0,
      y: 0,
      w: 1,
      h: 1,
    });
    e.objects.set('44444444-4444-4444-8444-444444444444', 'just a string');
    expect(e.scene.size).toBe(1);
    expect(e.scene.get(good ?? '')).toBeDefined();
  });

  it('follows remote changes and removes deleted objects from the index', () => {
    const a = makeEditor();
    const b = makeEditor();
    link(a.doc, b.doc);
    const id = a.actions.create({ type: 'rect', x: 10, y: 10, w: 20, h: 20 }) ?? '';
    expect(b.scene.get(id)?.x).toBe(10);
    a.actions.patchOne(id, { x: 500 });
    expect(b.scene.get(id)?.x).toBe(500);
    expect(b.scene.hit({ x: 15, y: 15 }, 0)).toBeUndefined();
    expect(b.scene.hit({ x: 510, y: 20 }, 0)?.id).toBe(id);
    a.actions.remove([id]);
    expect(b.scene.size).toBe(0);
    expect(b.scene.hit({ x: 510, y: 20 }, 0)).toBeUndefined();
  });

  it('picks the topmost object and queries a viewport', () => {
    const e = makeEditor();
    const low = e.actions.create({ type: 'rect', x: 0, y: 0, w: 100, h: 100 }) ?? '';
    const high = e.actions.create({ type: 'rect', x: 50, y: 50, w: 100, h: 100 }) ?? '';
    expect(e.scene.hit({ x: 75, y: 75 }, 0)?.id).toBe(high);
    expect(e.scene.hit({ x: 10, y: 10 }, 0)?.id).toBe(low);
    e.actions.create({ type: 'rect', x: 5000, y: 5000, w: 10, h: 10 });
    expect(e.scene.query({ x: 0, y: 0, w: 200, h: 200 })).toHaveLength(2);
  });
});

describe('actions', () => {
  it('refuses values that fail validation', () => {
    const e = makeEditor();
    const id = e.actions.create({ type: 'rect', w: 10, h: 10 }) ?? '';
    e.actions.patchOne(id, { x: Number.NaN });
    e.actions.patchOne(id, { stroke: 'url(javascript:1)' });
    e.actions.patchOne(id, { w: 1e12 });
    expect(e.scene.get(id)).toMatchObject({ x: 0, w: 10, stroke: '#1e1e1e' });
  });

  it('stops creating beyond the object limit', () => {
    const e = makeEditor();
    e.doc.transact(() => {
      for (let i = 0; i < 5000; i += 1) e.objects.set(`k${String(i)}`, 1);
    });
    expect(e.actions.create({ type: 'rect', w: 1, h: 1 })).toBeNull();
  });

  it('duplicates groups as new groups', () => {
    const e = makeEditor();
    const a = e.actions.create({ type: 'rect', w: 10, h: 10 }) ?? '';
    const b = e.actions.create({ type: 'rect', w: 10, h: 10 }) ?? '';
    e.actions.group([a, b]);
    const copies = e.actions.duplicate([a, b]);
    expect(copies).toHaveLength(2);
    const g0 = e.scene.get(a)?.group;
    const g1 = e.scene.get(copies[0] ?? '')?.group;
    expect(g1).toBeTruthy();
    expect(g1).not.toBe(g0);
    expect(e.scene.get(copies[1] ?? '')?.group).toBe(g1);
    expect(e.scene.get(copies[0] ?? '')?.x).toBe(16);
  });

  it('reorders layers', () => {
    const e = makeEditor();
    const [a, b, c] = [1, 2, 3].map(() => e.actions.create({ type: 'rect', w: 10, h: 10 }) ?? '');
    const order = () => e.scene.all().map((o) => o.id);
    expect(order()).toEqual([a, b, c]);
    e.actions.reorder([a ?? ''], 'front');
    expect(order()).toEqual([b, c, a]);
    e.actions.reorder([a ?? ''], 'backward');
    expect(order()).toEqual([b, a, c]);
    e.actions.reorder([a ?? ''], 'back');
    expect(order()).toEqual([a, b, c]);
    e.actions.reorder([a ?? ''], 'forward');
    expect(order()).toEqual([b, a, c]);
    e.actions.reorder([c ?? ''], 'back');
    expect(order()[0]).toBe(c);
  });
});

describe('undo and redo are per user', () => {
  it("undoing does not touch a collaborator's edits", () => {
    const a = makeEditor();
    const b = makeEditor();
    link(a.doc, b.doc);
    const fromA = a.actions.create({ type: 'rect', w: 10, h: 10 }) ?? '';
    a.history.stopCapturing();
    const fromB = b.actions.create({ type: 'ellipse', w: 10, h: 10 }) ?? '';
    expect(a.scene.size).toBe(2);
    a.history.undo();
    expect(a.scene.get(fromA)).toBeUndefined();
    expect(a.scene.get(fromB)).toBeDefined();
    expect(b.scene.get(fromB)).toBeDefined();
    b.history.undo();
    expect(a.scene.size).toBe(0);
    a.history.redo();
    expect(b.scene.get(fromA)).toBeDefined();
    expect(b.scene.get(fromB)).toBeUndefined();
  });

  it('reverts a whole drag as one step', () => {
    const e = makeEditor();
    e.controller.setTool('rect');
    drag(e, [10, 10], [110, 90]);
    expect(e.scene.size).toBe(1);
    key(e, 'z', { ctrl: true });
    expect(e.scene.size).toBe(0);
    key(e, 'z', { ctrl: true, shift: true });
    expect(e.scene.size).toBe(1);
  });
});

describe('controller', () => {
  it('draws a rectangle with a drag and returns to the select tool', () => {
    const e = makeEditor();
    e.controller.setTool('rect');
    drag(e, [100, 100], [60, 40]); // dragged up-left: bounds must still be positive
    const [o] = e.scene.all();
    expect(o).toMatchObject({ x: 60, y: 40, w: 40, h: 60 });
    expect(e.controller.tool).toBe('select');
    expect([...e.controller.selection]).toEqual([o?.id]);
  });

  it('gives a plain click a default size', () => {
    const e = makeEditor();
    e.controller.setTool('ellipse');
    click(e, 50, 50);
    expect(e.scene.all()[0]).toMatchObject({ w: 120, h: 80 });
  });

  it('makes squares and snapped lines with shift', () => {
    const e = makeEditor();
    e.controller.setTool('rect');
    drag(e, [0, 0], [100, 30], true);
    expect(e.scene.all()[0]).toMatchObject({ w: 100, h: 100 });
    e.controller.setTool('line');
    drag(e, [0, 200], [100, 205], true);
    const line = e.scene.all()[1];
    expect(line?.h).toBeCloseTo(0, 5);
  });

  it('moves, resizes and rotates the selection', () => {
    const e = makeEditor();
    const id = e.actions.create({ type: 'rect', x: 100, y: 100, w: 100, h: 100 }) ?? '';
    click(e, 150, 150);
    expect([...e.controller.selection]).toEqual([id]);
    drag(e, [150, 150], [170, 160]);
    expect(e.scene.get(id)).toMatchObject({ x: 120, y: 110 });
    // east handle at (220, 160)
    drag(e, [220, 160], [320, 160]);
    expect(e.scene.get(id)?.w).toBeCloseTo(200);
    // rotate handle sits above the top-centre
    const o = e.scene.get(id);
    const frame = e.controller.frame();
    if (!o || !frame) throw new Error('missing');
    drag(e, [frame.cx, frame.cy - frame.h / 2 - 28], [frame.cx + 200, frame.cy]);
    expect(e.scene.get(id)?.rotation).toBeCloseTo(Math.PI / 2, 1);
  });

  it('selects with a marquee and by groups, and deletes', () => {
    const e = makeEditor();
    const a = e.actions.create({ type: 'rect', x: 0, y: 0, w: 50, h: 50 }) ?? '';
    const b = e.actions.create({ type: 'rect', x: 100, y: 0, w: 50, h: 50 }) ?? '';
    e.actions.create({ type: 'rect', x: 1000, y: 1000, w: 50, h: 50 });
    drag(e, [-20, -20], [200, 100]);
    expect([...e.controller.selection].sort()).toEqual([a, b].sort());
    key(e, 'g', { ctrl: true });
    e.controller.setSelection([]);
    click(e, 20, 20);
    expect(e.controller.selection.size).toBe(2);
    key(e, 'Delete');
    expect(e.scene.size).toBe(1);
  });

  it('duplicates with ctrl+d and nudges with arrow keys', () => {
    const e = makeEditor();
    const id = e.actions.create({ type: 'rect', x: 0, y: 0, w: 10, h: 10 }) ?? '';
    e.controller.setSelection([id]);
    key(e, 'd', { ctrl: true });
    expect(e.scene.size).toBe(2);
    expect(e.controller.selection.has(id)).toBe(false);
    key(e, 'ArrowRight', { shift: true });
    const moved = [...e.controller.selection][0] ?? '';
    expect(e.scene.get(moved)?.x).toBe(26);
  });

  it('pans with the hand tool or space, and zooms about the cursor', () => {
    const e = makeEditor();
    e.controller.setTool('hand');
    drag(e, [100, 100], [160, 130]);
    expect(e.controller.camera).toMatchObject({ x: 60, y: 30, zoom: 1 });
    e.controller.setTool('select');
    key(e, ' ');
    drag(e, [0, 0], [10, 10]);
    e.controller.keyUp(' ');
    expect(e.controller.camera.x).toBe(70);
    const at = { x: 300, y: 200 };
    const before = screenToWorld(e.controller.camera, at);
    e.controller.wheel(-400, at);
    expect(e.controller.camera.zoom).toBeGreaterThan(1);
    const after = screenToWorld(e.controller.camera, at);
    expect(after.x).toBeCloseTo(before.x);
  });

  it('records a freehand stroke as normalised points', () => {
    const e = makeEditor();
    e.controller.setTool('draw');
    e.controller.pointerDown({ x: 10, y: 10, shift: false, button: 0 });
    for (const [x, y] of [
      [30, 20],
      [50, 50],
      [90, 60],
    ] as const) {
      e.controller.pointerMove({ x, y, shift: false, button: 0 });
    }
    e.controller.pointerUp();
    const o = e.scene.all()[0];
    expect(o).toMatchObject({ type: 'draw', x: 10, y: 10, w: 80, h: 50 });
    expect(o?.points[0]).toBe(0);
    expect(o?.points.at(-2)).toBe(1);
    expect(o?.points.every((p) => p >= 0 && p <= 1)).toBe(true);
  });

  it('opens text editing for new sticky notes and on enter', () => {
    const e = makeEditor();
    e.controller.setTool('sticky');
    click(e, 40, 40);
    const id = [...e.controller.selection][0] ?? '';
    expect(e.controller.editingId).toBe(id);
    expect(e.scene.get(id)).toMatchObject({ type: 'sticky', fill: '#ffd43b' });
    e.controller.editingId = null;
    key(e, 'Enter');
    expect(e.controller.editingId).toBe(id);
  });

  it('ignores selection ids that a collaborator deleted', () => {
    const a = makeEditor();
    const b = makeEditor();
    link(a.doc, b.doc);
    const id = a.actions.create({ type: 'rect', w: 10, h: 10 }) ?? '';
    b.controller.setSelection([id]);
    a.actions.remove([id]);
    b.controller.pruneSelection();
    expect(b.controller.selection.size).toBe(0);
  });

  it('never clears a sticky fill', () => {
    const e = makeEditor();
    e.controller.setTool('sticky');
    click(e, 0, 0);
    e.controller.applyStyle({ fill: null });
    expect(e.scene.all()[0]?.fill).toBe('#ffd43b');
  });
});

describe('wrapText', () => {
  const measure = (s: string) => s.length * 10;
  it('wraps on word boundaries and honours newlines', () => {
    expect(wrapText('aaa bbb ccc', 70, measure)).toEqual(['aaa bbb', 'ccc']);
    expect(wrapText('a\n\nb', 100, measure)).toEqual(['a', '', 'b']);
  });
  it('breaks a word wider than the box', () => {
    const lines = wrapText('abcdefghij', 40, measure);
    expect(lines.every((l) => measure(l) <= 40)).toBe(true);
    expect(lines.join('')).toBe('abcdefghij');
  });
  it('terminates on tiny widths', () => {
    expect(wrapText('hello', 1, measure).join('')).toBe('hello');
  });
});
