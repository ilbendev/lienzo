import type { BoardObject } from '@lienzo/shared';

export interface Vec {
  x: number;
  y: number;
}
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
/** screen = world * zoom + (x, y) */
export interface Camera {
  x: number;
  y: number;
  zoom: number;
}

export const MIN_ZOOM = 0.05;
export const MAX_ZOOM = 8;
export const MIN_SIZE = 1;

export const clampZoom = (zoom: number): number => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));

export const screenToWorld = (cam: Camera, p: Vec): Vec => ({
  x: (p.x - cam.x) / cam.zoom,
  y: (p.y - cam.y) / cam.zoom,
});
export const worldToScreen = (cam: Camera, p: Vec): Vec => ({
  x: p.x * cam.zoom + cam.x,
  y: p.y * cam.zoom + cam.y,
});

/** Zooms by `factor` keeping the world point under `screenPoint` fixed. */
export function zoomAt(cam: Camera, factor: number, screenPoint: Vec): Camera {
  const zoom = clampZoom(cam.zoom * factor);
  const world = screenToWorld(cam, screenPoint);
  return { zoom, x: screenPoint.x - world.x * zoom, y: screenPoint.y - world.y * zoom };
}

export function rotate(p: Vec, angle: number): Vec {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return { x: p.x * cos - p.y * sin, y: p.x * sin + p.y * cos };
}

export const centerOf = (o: Pick<BoardObject, 'x' | 'y' | 'w' | 'h'>): Vec => ({
  x: o.x + o.w / 2,
  y: o.y + o.h / 2,
});

export function toLocal(o: BoardObject, world: Vec): Vec {
  const c = centerOf(o);
  return rotate({ x: world.x - c.x, y: world.y - c.y }, -o.rotation);
}

export function toWorld(o: BoardObject, local: Vec): Vec {
  const c = centerOf(o);
  const r = rotate(local, o.rotation);
  return { x: c.x + r.x, y: c.y + r.y };
}

export function corners(o: BoardObject): Vec[] {
  const hw = Math.abs(o.w) / 2;
  const hh = Math.abs(o.h) / 2;
  return [
    toWorld(o, { x: -hw, y: -hh }),
    toWorld(o, { x: hw, y: -hh }),
    toWorld(o, { x: hw, y: hh }),
    toWorld(o, { x: -hw, y: hh }),
  ];
}

/** Axis-aligned bounds of the rotated box, grown by half the stroke. */
export function objectBounds(o: BoardObject): Rect {
  const pts = corners(o);
  const pad = o.strokeWidth / 2;
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const minX = Math.min(...xs) - pad;
  const minY = Math.min(...ys) - pad;
  return { x: minX, y: minY, w: Math.max(...xs) + pad - minX, h: Math.max(...ys) + pad - minY };
}

export const rectsIntersect = (a: Rect, b: Rect): boolean =>
  a.x <= b.x + b.w && b.x <= a.x + a.w && a.y <= b.y + b.h && b.y <= a.y + a.h;

export function distToSegment(p: Vec, a: Vec, b: Vec): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** Local polyline of a freehand stroke, in box coordinates centred on the box. */
export function drawPolyline(o: BoardObject): Vec[] {
  const w = Math.abs(o.w);
  const h = Math.abs(o.h);
  const out: Vec[] = [];
  for (let i = 0; i + 1 < o.points.length; i += 2) {
    out.push({ x: ((o.points[i] ?? 0) - 0.5) * w, y: ((o.points[i + 1] ?? 0) - 0.5) * h });
  }
  return out;
}

export function hitObject(o: BoardObject, world: Vec, tolerance: number): boolean {
  const l = toLocal(o, world);
  const hw = Math.abs(o.w) / 2;
  const hh = Math.abs(o.h) / 2;
  const reach = tolerance + o.strokeWidth / 2;
  switch (o.type) {
    case 'ellipse': {
      const rx = hw + tolerance;
      const ry = hh + tolerance;
      return (l.x / rx) ** 2 + (l.y / ry) ** 2 <= 1;
    }
    case 'line':
    case 'arrow':
      return distToSegment(l, { x: -o.w / 2, y: -o.h / 2 }, { x: o.w / 2, y: o.h / 2 }) <= reach;
    case 'draw': {
      const pts = drawPolyline(o);
      if (pts.length === 1 && pts[0]) return Math.hypot(l.x - pts[0].x, l.y - pts[0].y) <= reach;
      for (let i = 0; i + 1 < pts.length; i += 1) {
        const a = pts[i];
        const b = pts[i + 1];
        if (a && b && distToSegment(l, a, b) <= reach) return true;
      }
      return false;
    }
    default:
      return Math.abs(l.x) <= hw + tolerance && Math.abs(l.y) <= hh + tolerance;
  }
}

/* ---------- selection frame and handles ---------- */

export interface Frame {
  cx: number;
  cy: number;
  w: number;
  h: number;
  rotation: number;
}

export const HANDLE_NAMES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as const;
export type HandleName = (typeof HANDLE_NAMES)[number] | 'rotate';

const HANDLE_DIR: Record<(typeof HANDLE_NAMES)[number], Vec> = {
  nw: { x: -1, y: -1 },
  n: { x: 0, y: -1 },
  ne: { x: 1, y: -1 },
  e: { x: 1, y: 0 },
  se: { x: 1, y: 1 },
  s: { x: 0, y: 1 },
  sw: { x: -1, y: 1 },
  w: { x: -1, y: 0 },
};

export const ROTATE_HANDLE_OFFSET = 28;

/** One object keeps its own rotation; several objects share an unrotated bounding frame. */
export function selectionFrame(objects: readonly BoardObject[]): Frame | null {
  const first = objects[0];
  if (!first) return null;
  if (objects.length === 1) {
    const c = centerOf(first);
    return {
      cx: c.x,
      cy: c.y,
      w: Math.abs(first.w),
      h: Math.abs(first.h),
      rotation: first.rotation,
    };
  }
  const boxes = objects.map(objectBounds);
  const minX = Math.min(...boxes.map((b) => b.x));
  const minY = Math.min(...boxes.map((b) => b.y));
  const maxX = Math.max(...boxes.map((b) => b.x + b.w));
  const maxY = Math.max(...boxes.map((b) => b.y + b.h));
  return {
    cx: (minX + maxX) / 2,
    cy: (minY + maxY) / 2,
    w: maxX - minX,
    h: maxY - minY,
    rotation: 0,
  };
}

export function frameToWorld(f: Frame, local: Vec): Vec {
  const r = rotate(local, f.rotation);
  return { x: f.cx + r.x, y: f.cy + r.y };
}

export function handlePositions(f: Frame, zoom: number): Record<HandleName, Vec> {
  const result = {} as Record<HandleName, Vec>;
  for (const name of HANDLE_NAMES) {
    const d = HANDLE_DIR[name];
    result[name] = frameToWorld(f, { x: (d.x * f.w) / 2, y: (d.y * f.h) / 2 });
  }
  result.rotate = frameToWorld(f, { x: 0, y: -f.h / 2 - ROTATE_HANDLE_OFFSET / zoom });
  return result;
}

export function hitHandle(f: Frame, world: Vec, zoom: number, slopPx = 8): HandleName | null {
  const positions = handlePositions(f, zoom);
  const names: HandleName[] = ['rotate', ...HANDLE_NAMES];
  for (const name of names) {
    const p = positions[name];
    if (Math.hypot(world.x - p.x, world.y - p.y) <= slopPx / zoom) return name;
  }
  return null;
}

/* ---------- transforms (pure; callers write the result to the document) ---------- */

export type BoxPatch = Pick<BoardObject, 'x' | 'y' | 'w' | 'h'>;

/** Resizes one (possibly rotated) object by dragging `handle` to `pointer`. */
export function resizeSingle(
  o: BoardObject,
  handle: Exclude<HandleName, 'rotate'>,
  pointer: Vec,
  keepAspect: boolean,
): BoxPatch {
  const dir = HANDLE_DIR[handle];
  const hw = Math.abs(o.w) / 2;
  const hh = Math.abs(o.h) / 2;
  const p = toLocal(o, pointer);
  const anchor = { x: -dir.x * hw, y: -dir.y * hh };
  let left = -hw;
  let right = hw;
  let top = -hh;
  let bottom = hh;
  if (dir.x !== 0) {
    left = Math.min(anchor.x, p.x);
    right = Math.max(anchor.x, p.x);
  }
  if (dir.y !== 0) {
    top = Math.min(anchor.y, p.y);
    bottom = Math.max(anchor.y, p.y);
  }
  let w = Math.max(MIN_SIZE, right - left);
  let h = Math.max(MIN_SIZE, bottom - top);
  if (keepAspect && dir.x !== 0 && dir.y !== 0 && hw > 0 && hh > 0) {
    const s = Math.max(w / (2 * hw), h / (2 * hh));
    w = 2 * hw * s;
    h = 2 * hh * s;
  }
  if (dir.x > 0) {
    left = anchor.x;
    right = left + w;
  } else if (dir.x < 0) {
    right = anchor.x;
    left = right - w;
  }
  if (dir.y > 0) {
    top = anchor.y;
    bottom = top + h;
  } else if (dir.y < 0) {
    bottom = anchor.y;
    top = bottom - h;
  }
  const centreLocal = { x: (left + right) / 2, y: (top + bottom) / 2 };
  const c = toWorld(o, centreLocal);
  const sw = o.w < 0 ? -w : w;
  const sh = o.h < 0 ? -h : h;
  return { x: c.x - sw / 2, y: c.y - sh / 2, w: sw, h: sh };
}

/** Scales several objects about the opposite corner or edge of their shared frame. */
export function scaleAbout(
  objects: readonly BoardObject[],
  frame: Frame,
  handle: Exclude<HandleName, 'rotate'>,
  pointer: Vec,
): Map<string, BoxPatch> {
  const dir = HANDLE_DIR[handle];
  const anchor = { x: frame.cx - (dir.x * frame.w) / 2, y: frame.cy - (dir.y * frame.h) / 2 };
  const grabbed = { x: frame.cx + (dir.x * frame.w) / 2, y: frame.cy + (dir.y * frame.h) / 2 };
  const sx =
    dir.x === 0 || grabbed.x === anchor.x ? 1 : (pointer.x - anchor.x) / (grabbed.x - anchor.x);
  const sy =
    dir.y === 0 || grabbed.y === anchor.y ? 1 : (pointer.y - anchor.y) / (grabbed.y - anchor.y);
  const out = new Map<string, BoxPatch>();
  for (const o of objects) {
    const c = centerOf(o);
    const nc = { x: anchor.x + (c.x - anchor.x) * sx, y: anchor.y + (c.y - anchor.y) * sy };
    const isLine = o.type === 'line' || o.type === 'arrow';
    const w = isLine ? o.w * sx : Math.max(MIN_SIZE, Math.abs(o.w * sx));
    const h = isLine ? o.h * sy : Math.max(MIN_SIZE, Math.abs(o.h * sy));
    out.set(o.id, { x: nc.x - w / 2, y: nc.y - h / 2, w, h });
  }
  return out;
}

/** Rotates objects by `delta` radians about `pivot`, turning each object with the group. */
export function rotateAbout(
  objects: readonly BoardObject[],
  pivot: Vec,
  delta: number,
): Map<string, Pick<BoardObject, 'x' | 'y' | 'rotation'>> {
  const out = new Map<string, Pick<BoardObject, 'x' | 'y' | 'rotation'>>();
  for (const o of objects) {
    const c = centerOf(o);
    const r = rotate({ x: c.x - pivot.x, y: c.y - pivot.y }, delta);
    out.set(o.id, {
      x: pivot.x + r.x - o.w / 2,
      y: pivot.y + r.y - o.h / 2,
      rotation: o.rotation + delta,
    });
  }
  return out;
}

export function boundsOfAll(objects: readonly BoardObject[]): Rect | null {
  if (objects.length === 0) return null;
  const boxes = objects.map(objectBounds);
  const minX = Math.min(...boxes.map((b) => b.x));
  const minY = Math.min(...boxes.map((b) => b.y));
  return {
    x: minX,
    y: minY,
    w: Math.max(...boxes.map((b) => b.x + b.w)) - minX,
    h: Math.max(...boxes.map((b) => b.y + b.h)) - minY,
  };
}
