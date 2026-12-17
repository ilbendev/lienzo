import { parseObject, type BoardObject } from '@lienzo/shared';
import { describe, expect, it } from 'vitest';
import {
  centerOf,
  distToSegment,
  hitObject,
  objectBounds,
  resizeSingle,
  rotateAbout,
  scaleAbout,
  screenToWorld,
  selectionFrame,
  toWorld,
  worldToScreen,
  zoomAt,
  MAX_ZOOM,
  MIN_ZOOM,
} from './geometry.js';

const make = (patch: Record<string, unknown>): BoardObject => {
  const o = parseObject({
    id: '3f6c1b0e-5a2d-4d8e-9c1a-0b7f2d4e6a11',
    type: 'rect',
    x: 0,
    y: 0,
    w: 100,
    h: 50,
    ...patch,
  });
  if (!o) throw new Error('invalid test object');
  return o;
};

describe('camera', () => {
  it('converts between screen and world', () => {
    const cam = { x: 30, y: -20, zoom: 2 };
    const p = { x: 111, y: 47 };
    const back = worldToScreen(cam, screenToWorld(cam, p));
    expect(back.x).toBeCloseTo(p.x);
    expect(back.y).toBeCloseTo(p.y);
  });

  it('zooms about the cursor and clamps', () => {
    const cam = { x: 10, y: 10, zoom: 1 };
    const at = { x: 200, y: 150 };
    const before = screenToWorld(cam, at);
    const next = zoomAt(cam, 3, at);
    const after = screenToWorld(next, at);
    expect(after.x).toBeCloseTo(before.x);
    expect(after.y).toBeCloseTo(before.y);
    expect(zoomAt(cam, 1e9, at).zoom).toBe(MAX_ZOOM);
    expect(zoomAt(cam, 1e-9, at).zoom).toBe(MIN_ZOOM);
  });
});

describe('hit testing', () => {
  it('hits inside a rectangle and misses outside', () => {
    const r = make({});
    expect(hitObject(r, { x: 50, y: 25 }, 0)).toBe(true);
    expect(hitObject(r, { x: 101, y: 25 }, 0)).toBe(false);
    expect(hitObject(r, { x: 103, y: 25 }, 4)).toBe(true);
  });

  it('respects rotation', () => {
    const r = make({ rotation: Math.PI / 2 }); // 100x50 becomes 50 wide, 100 tall around (50,25)
    expect(hitObject(r, { x: 50, y: -20 }, 0)).toBe(true);
    expect(hitObject(r, { x: 95, y: 25 }, 0)).toBe(false);
  });

  it('treats an ellipse as round, not as its bounding box', () => {
    const e = make({ type: 'ellipse' });
    expect(hitObject(e, { x: 50, y: 25 }, 0)).toBe(true);
    expect(hitObject(e, { x: 2, y: 2 }, 0)).toBe(false);
  });

  it('hits a line near the segment only', () => {
    const l = make({ type: 'line', w: 100, h: 100 });
    expect(hitObject(l, { x: 50, y: 52 }, 3)).toBe(true);
    expect(hitObject(l, { x: 80, y: 20 }, 3)).toBe(false);
    const back = make({ type: 'line', w: -100, h: 100 }); // runs from (0,0) down-left
    expect(hitObject(back, { x: -50, y: 50 }, 3)).toBe(true);
  });

  it('hits a freehand stroke along its path', () => {
    const d = make({ type: 'draw', w: 100, h: 100, points: [0, 0, 1, 1] });
    expect(hitObject(d, { x: 50, y: 50 }, 3)).toBe(true);
    expect(hitObject(d, { x: 90, y: 10 }, 3)).toBe(false);
  });

  it('measures distance to a segment', () => {
    expect(distToSegment({ x: 5, y: 3 }, { x: 0, y: 0 }, { x: 10, y: 0 })).toBeCloseTo(3);
    expect(distToSegment({ x: 14, y: 3 }, { x: 0, y: 0 }, { x: 10, y: 0 })).toBeCloseTo(5);
  });

  it('computes the bounds of a rotated box', () => {
    const b = objectBounds(make({ strokeWidth: 2, rotation: Math.PI / 2 }));
    expect(b.w).toBeCloseTo(52);
    expect(b.h).toBeCloseTo(102);
  });
});

describe('transforms', () => {
  it('resizes from the east handle without moving the west edge, even when rotated', () => {
    const o = make({ rotation: Math.PI / 4 });
    const westBefore = toWorld(o, { x: -50, y: 0 });
    const pointer = toWorld(o, { x: 90, y: 0 });
    const patch = resizeSingle(o, 'e', pointer, false);
    const resized = make({ ...patch, rotation: Math.PI / 4 });
    const westAfter = toWorld(resized, { x: -Math.abs(resized.w) / 2, y: 0 });
    expect(Math.abs(patch.w)).toBeCloseTo(140);
    expect(patch.h).toBeCloseTo(50);
    expect(westAfter.x).toBeCloseTo(westBefore.x);
    expect(westAfter.y).toBeCloseTo(westBefore.y);
  });

  it('keeps the aspect ratio on a corner drag when asked', () => {
    const o = make({});
    const patch = resizeSingle(o, 'se', { x: 300, y: 60 }, true);
    expect(patch.w / patch.h).toBeCloseTo(2);
  });

  it('never collapses below the minimum size', () => {
    const patch = resizeSingle(make({}), 'e', { x: 0, y: 25 }, false);
    expect(patch.w).toBeGreaterThanOrEqual(1);
  });

  it('keeps the sign of a line when resizing', () => {
    const patch = resizeSingle(
      make({ type: 'line', w: -100, h: 40 }),
      'e',
      { x: 10, y: 20 },
      false,
    );
    expect(patch.w).toBeLessThan(0);
  });

  it('scales several objects about the opposite corner', () => {
    const a = make({ id: '11111111-1111-4111-8111-111111111111', x: 0, y: 0, w: 10, h: 10 });
    const b = make({ id: '22222222-2222-4222-8222-222222222222', x: 90, y: 90, w: 10, h: 10 });
    const frame = selectionFrame([a, b]);
    if (!frame) throw new Error('no frame');
    const out = scaleAbout([a, b], frame, 'se', { x: 200, y: 200 });
    // The frame includes half the stroke, so the anchor is the frame's top-left corner.
    const anchorX = frame.cx - frame.w / 2;
    const scale = (200 - anchorX) / frame.w;
    expect(out.get(a.id)?.w).toBeCloseTo(10 * scale);
    expect(out.get(b.id)?.w).toBeCloseTo(10 * scale);
    // The anchor stays put: the first object's centre moves by exactly the scale factor.
    const aCentre = 5;
    const expectedCentre = anchorX + (aCentre - anchorX) * scale;
    expect((out.get(a.id)?.x ?? 0) + (out.get(a.id)?.w ?? 0) / 2).toBeCloseTo(expectedCentre);
    // The far corner follows the pointer.
    const far = out.get(b.id);
    expect((far?.x ?? 0) + (far?.w ?? 0) / 2 + (10 * scale) / 2 + 1 * scale).toBeCloseTo(200, 0);
  });

  it('rotates a group about its pivot and turns each member', () => {
    const a = make({ x: 100, y: -5, w: 10, h: 10 });
    const out = rotateAbout([a], { x: 0, y: 0 }, Math.PI / 2);
    const moved = out.get(a.id);
    expect(moved?.rotation).toBeCloseTo(Math.PI / 2);
    const c = centerOf({ x: moved?.x ?? 0, y: moved?.y ?? 0, w: 10, h: 10 });
    expect(c.x).toBeCloseTo(0);
    expect(c.y).toBeCloseTo(105);
  });
});
