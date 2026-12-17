import {
  DEFAULT_STICKY,
  DEFAULT_STROKE,
  DOC_LIMITS,
  type BoardObject,
  type ObjectType,
} from '@lienzo/shared';
import type * as Y from 'yjs';
import type { Actions, LayerMove, Patch } from './actions.js';
import {
  boundsOfAll,
  clampZoom,
  hitHandle,
  objectBounds,
  rectsIntersect,
  resizeSingle,
  rotateAbout,
  scaleAbout,
  screenToWorld,
  selectionFrame,
  zoomAt,
  type Camera,
  type Frame,
  type HandleName,
  type Rect,
  type Vec,
} from './geometry.js';
import type { Scene } from './scene.js';

export type Tool =
  'select' | 'rect' | 'ellipse' | 'arrow' | 'line' | 'text' | 'sticky' | 'draw' | 'hand';

export interface PointerInput {
  /** Position in CSS pixels relative to the canvas. */
  x: number;
  y: number;
  shift: boolean;
  button: number;
}

export interface KeyInput {
  key: string;
  ctrl: boolean;
  shift: boolean;
}

export interface Style {
  stroke: string;
  fill: string | null;
  strokeWidth: number;
}

type Gesture =
  | { kind: 'idle' }
  | { kind: 'pan'; startScreen: Vec; startCamera: Camera }
  | { kind: 'create'; id: string; type: ObjectType; start: Vec }
  | { kind: 'draw'; points: Vec[] }
  | { kind: 'move'; start: Vec; snapshot: BoardObject[] }
  | { kind: 'resize'; handle: Exclude<HandleName, 'rotate'>; snapshot: BoardObject[]; frame: Frame }
  | { kind: 'rotate'; snapshot: BoardObject[]; frame: Frame; startAngle: number }
  | { kind: 'marquee'; start: Vec; additive: boolean; base: Set<string> };

const DEFAULT_SIZE: Record<
  'rect' | 'ellipse' | 'arrow' | 'line' | 'sticky' | 'text',
  { w: number; h: number }
> = {
  rect: { w: 120, h: 80 },
  ellipse: { w: 120, h: 80 },
  arrow: { w: 120, h: 0 },
  line: { w: 120, h: 0 },
  sticky: { w: 160, h: 160 },
  text: { w: 200, h: 40 },
};
const SHAPE_TOOLS = new Set<Tool>(['rect', 'ellipse', 'arrow', 'line']);
const TOOL_KEYS: Record<string, Tool> = {
  v: 'select',
  r: 'rect',
  o: 'ellipse',
  a: 'arrow',
  l: 'line',
  t: 'text',
  n: 'sticky',
  p: 'draw',
  h: 'hand',
};
const SNAP = Math.PI / 12;

/** Turns pointer and keyboard input into document edits and view changes. Holds no DOM. */
export class EditorController {
  camera: Camera = { x: 0, y: 0, zoom: 1 };
  tool: Tool = 'select';
  selection = new Set<string>();
  marquee: Rect | null = null;
  draft: Vec[] = [];
  /** Set when the UI should open the text editor for this object. */
  editingId: string | null = null;
  style: Style = { stroke: DEFAULT_STROKE, fill: null, strokeWidth: 2 };
  onChange: (() => void) | null = null;
  /** Pointer position in world coordinates, or null when it leaves the canvas. */
  onCursor: ((world: Vec | null) => void) | null = null;
  private gesture: Gesture = { kind: 'idle' };
  private spaceHeld = false;

  constructor(
    readonly scene: Scene,
    private readonly actions: Actions,
    private readonly history: Y.UndoManager,
  ) {}

  get gestureKind(): string {
    return this.gesture.kind;
  }

  private changed(): void {
    this.onChange?.();
  }

  selectedObjects(): BoardObject[] {
    const out: BoardObject[] = [];
    for (const id of this.selection) {
      const o = this.scene.get(id);
      if (o) out.push(o);
    }
    return out;
  }

  frame(): Frame | null {
    return selectionFrame(this.selectedObjects());
  }

  setTool(tool: Tool): void {
    this.tool = tool;
    this.changed();
  }

  setSelection(ids: Iterable<string>): void {
    this.selection = new Set(ids);
    this.changed();
  }

  /** Drops ids whose objects disappeared (deleted locally or by a collaborator). */
  pruneSelection(): void {
    let removed = false;
    for (const id of this.selection) {
      if (!this.scene.get(id)) {
        this.selection.delete(id);
        removed = true;
      }
    }
    if (removed) this.changed();
  }

  applyStyle(patch: Partial<Style>): void {
    this.style = { ...this.style, ...patch };
    const updates = new Map<string, Patch>();
    for (const id of this.selection) {
      const o = this.scene.get(id);
      if (!o) continue;
      const p: Patch = {};
      if (patch.stroke !== undefined) p.stroke = patch.stroke;
      // Sticky notes always keep a fill; clearing it would make them invisible.
      if (patch.fill !== undefined && (patch.fill !== null || o.type !== 'sticky'))
        p.fill = patch.fill;
      if (patch.strokeWidth !== undefined) p.strokeWidth = patch.strokeWidth;
      updates.set(id, p);
    }
    if (updates.size > 0) {
      this.history.stopCapturing();
      this.actions.patch(updates);
    }
    this.changed();
  }

  /* ---------- pointer ---------- */

  pointerDown(p: PointerInput): void {
    const world = screenToWorld(this.camera, p);
    const tol = 6 / this.camera.zoom;
    this.history.stopCapturing();
    this.editingId = null;

    if (p.button === 1 || this.spaceHeld || this.tool === 'hand') {
      this.gesture = {
        kind: 'pan',
        startScreen: { x: p.x, y: p.y },
        startCamera: { ...this.camera },
      };
      return;
    }
    if (this.tool === 'select') {
      this.selectPointerDown(p, world, tol);
    } else if (SHAPE_TOOLS.has(this.tool)) {
      this.startCreate(this.tool, world);
    } else if (this.tool === 'sticky' || this.tool === 'text') {
      this.placeText(this.tool, world);
    } else if (this.tool === 'draw') {
      this.gesture = { kind: 'draw', points: [world] };
      this.draft = [world];
    }
    this.changed();
  }

  private selectPointerDown(p: PointerInput, world: Vec, tol: number): void {
    const frame = this.frame();
    if (frame) {
      const handle = hitHandle(frame, world, this.camera.zoom);
      if (handle === 'rotate') {
        this.gesture = {
          kind: 'rotate',
          snapshot: this.selectedObjects(),
          frame,
          startAngle: Math.atan2(world.y - frame.cy, world.x - frame.cx),
        };
        return;
      }
      if (handle) {
        this.gesture = { kind: 'resize', handle, snapshot: this.selectedObjects(), frame };
        return;
      }
    }
    const hit = this.scene.hit(world, tol);
    if (hit) {
      const members = this.scene.groupOf(hit.id);
      if (p.shift) {
        const allIn = members.every((id) => this.selection.has(id));
        for (const id of members) {
          if (allIn) this.selection.delete(id);
          else this.selection.add(id);
        }
      } else if (!this.selection.has(hit.id)) {
        this.selection = new Set(members);
      }
      if (this.selection.has(hit.id)) {
        this.gesture = { kind: 'move', start: world, snapshot: this.selectedObjects() };
      }
      return;
    }
    const base = p.shift ? new Set(this.selection) : new Set<string>();
    if (!p.shift) this.selection = new Set();
    this.gesture = { kind: 'marquee', start: world, additive: p.shift, base };
    this.marquee = { x: world.x, y: world.y, w: 0, h: 0 };
  }

  private startCreate(type: ObjectType, world: Vec): void {
    const id = this.actions.create({
      type,
      x: world.x,
      y: world.y,
      w: 0,
      h: 0,
      stroke: this.style.stroke,
      fill: type === 'line' || type === 'arrow' ? null : this.style.fill,
      strokeWidth: this.style.strokeWidth,
    });
    if (!id) return;
    this.gesture = { kind: 'create', id, type, start: world };
    this.selection = new Set([id]);
  }

  private placeText(tool: 'text' | 'sticky', world: Vec): void {
    const size = DEFAULT_SIZE[tool];
    const id = this.actions.create({
      type: tool,
      x: world.x,
      y: world.y,
      w: size.w,
      h: size.h,
      stroke: this.style.stroke,
      fill: tool === 'sticky' ? (this.style.fill ?? DEFAULT_STICKY) : null,
      strokeWidth: 1,
    });
    if (!id) return;
    this.selection = new Set([id]);
    this.editingId = id;
    this.tool = 'select';
  }

  pointerLeave(): void {
    this.onCursor?.(null);
  }

  pointerMove(p: PointerInput): void {
    const g = this.gesture;
    const world = screenToWorld(this.camera, p);
    this.onCursor?.(world);
    if (g.kind === 'idle') return;
    switch (g.kind) {
      case 'pan':
        this.camera = {
          zoom: g.startCamera.zoom,
          x: g.startCamera.x + (p.x - g.startScreen.x),
          y: g.startCamera.y + (p.y - g.startScreen.y),
        };
        break;
      case 'create':
        this.updateCreate(g, world, p.shift);
        break;
      case 'draw':
        this.addDrawPoint(g, world);
        break;
      case 'move': {
        let dx = world.x - g.start.x;
        let dy = world.y - g.start.y;
        if (p.shift) {
          if (Math.abs(dx) > Math.abs(dy)) dy = 0;
          else dx = 0;
        }
        this.actions.patch(new Map(g.snapshot.map((o) => [o.id, { x: o.x + dx, y: o.y + dy }])));
        break;
      }
      case 'resize': {
        const only = g.snapshot[0];
        if (g.snapshot.length === 1 && only) {
          this.actions.patch(new Map([[only.id, resizeSingle(only, g.handle, world, p.shift)]]));
        } else {
          this.actions.patch(scaleAbout(g.snapshot, g.frame, g.handle, world));
        }
        break;
      }
      case 'rotate': {
        let delta = Math.atan2(world.y - g.frame.cy, world.x - g.frame.cx) - g.startAngle;
        const only = g.snapshot[0];
        if (g.snapshot.length === 1 && only) {
          let rotation = only.rotation + delta;
          if (p.shift) rotation = Math.round(rotation / SNAP) * SNAP;
          this.actions.patchOne(only.id, { rotation });
        } else {
          if (p.shift) delta = Math.round(delta / SNAP) * SNAP;
          this.actions.patch(rotateAbout(g.snapshot, { x: g.frame.cx, y: g.frame.cy }, delta));
        }
        break;
      }
      case 'marquee': {
        this.marquee = {
          x: Math.min(g.start.x, world.x),
          y: Math.min(g.start.y, world.y),
          w: Math.abs(world.x - g.start.x),
          h: Math.abs(world.y - g.start.y),
        };
        const next = new Set(g.base);
        for (const o of this.scene.query(this.marquee)) {
          if (rectsIntersect(objectBounds(o), this.marquee)) {
            for (const id of this.scene.groupOf(o.id)) next.add(id);
          }
        }
        this.selection = next;
        break;
      }
    }
    this.changed();
  }

  private updateCreate(g: Extract<Gesture, { kind: 'create' }>, world: Vec, shift: boolean): void {
    let dx = world.x - g.start.x;
    let dy = world.y - g.start.y;
    if (g.type === 'line' || g.type === 'arrow') {
      if (shift) {
        const len = Math.hypot(dx, dy);
        const angle = Math.round(Math.atan2(dy, dx) / SNAP) * SNAP;
        dx = Math.cos(angle) * len;
        dy = Math.sin(angle) * len;
      }
      this.actions.patchOne(g.id, { x: g.start.x, y: g.start.y, w: dx, h: dy });
      return;
    }
    if (shift) {
      const side = Math.max(Math.abs(dx), Math.abs(dy));
      dx = Math.sign(dx || 1) * side;
      dy = Math.sign(dy || 1) * side;
    }
    this.actions.patchOne(g.id, {
      x: Math.min(g.start.x, g.start.x + dx),
      y: Math.min(g.start.y, g.start.y + dy),
      w: Math.abs(dx),
      h: Math.abs(dy),
    });
  }

  private addDrawPoint(g: Extract<Gesture, { kind: 'draw' }>, world: Vec): void {
    const last = g.points[g.points.length - 1];
    if (last && Math.hypot(world.x - last.x, world.y - last.y) < 1.5 / this.camera.zoom) return;
    if (g.points.length < DOC_LIMITS.maxDrawPoints * 4) g.points.push(world);
    this.draft = g.points;
  }

  pointerUp(): void {
    const g = this.gesture;
    this.gesture = { kind: 'idle' };
    if (g.kind === 'create') this.finishCreate(g);
    else if (g.kind === 'draw') this.finishDraw(g);
    else if (g.kind === 'marquee') this.marquee = null;
    this.history.stopCapturing();
    this.changed();
  }

  private finishCreate(g: Extract<Gesture, { kind: 'create' }>): void {
    const o = this.scene.get(g.id);
    if (o && Math.abs(o.w) < 3 / this.camera.zoom && Math.abs(o.h) < 3 / this.camera.zoom) {
      // A plain click drops a default-sized shape instead of an invisible one.
      const size = DEFAULT_SIZE[g.type as keyof typeof DEFAULT_SIZE];
      this.actions.patchOne(g.id, { w: size.w, h: size.h });
    }
    this.tool = 'select';
  }

  private finishDraw(g: Extract<Gesture, { kind: 'draw' }>): void {
    this.draft = [];
    let pts = g.points;
    if (pts.length < 2) return;
    if (pts.length > DOC_LIMITS.maxDrawPoints) {
      const step = Math.ceil(pts.length / DOC_LIMITS.maxDrawPoints);
      pts = pts.filter((_, i) => i % step === 0 || i === pts.length - 1);
    }
    const minX = Math.min(...pts.map((q) => q.x));
    const minY = Math.min(...pts.map((q) => q.y));
    const w = Math.max(1, Math.max(...pts.map((q) => q.x)) - minX);
    const h = Math.max(1, Math.max(...pts.map((q) => q.y)) - minY);
    const points = pts.flatMap((q) => [(q.x - minX) / w, (q.y - minY) / h]);
    const id = this.actions.create({
      type: 'draw',
      x: minX,
      y: minY,
      w,
      h,
      points,
      stroke: this.style.stroke,
      strokeWidth: this.style.strokeWidth,
    });
    if (id) this.selection = new Set([id]);
  }

  /* ---------- view ---------- */

  wheel(deltaY: number, at: Vec): void {
    this.camera = zoomAt(this.camera, Math.exp(-deltaY * 0.0015), at);
    this.changed();
  }

  zoomBy(factor: number, at: Vec): void {
    this.camera = zoomAt(this.camera, factor, at);
    this.changed();
  }

  resetZoom(at: Vec): void {
    this.camera = zoomAt(this.camera, 1 / this.camera.zoom, at);
    this.changed();
  }

  fitToContent(viewport: { w: number; h: number }): void {
    const b = boundsOfAll(this.scene.all());
    if (!b || viewport.w <= 0 || viewport.h <= 0) return;
    const margin = 48;
    const zoom = clampZoom(
      Math.min(
        (viewport.w - margin * 2) / Math.max(b.w, 1),
        (viewport.h - margin * 2) / Math.max(b.h, 1),
      ),
    );
    this.camera = {
      zoom,
      x: viewport.w / 2 - (b.x + b.w / 2) * zoom,
      y: viewport.h / 2 - (b.y + b.h / 2) * zoom,
    };
    this.changed();
  }

  /* ---------- keyboard ---------- */

  keyUp(key: string): void {
    if (key === ' ') this.spaceHeld = false;
  }

  /** Returns true when the key was handled (the caller should prevent the browser default). */
  keyDown(k: KeyInput, viewport: { w: number; h: number }): boolean {
    const key = k.key.toLowerCase();
    const centre = { x: viewport.w / 2, y: viewport.h / 2 };
    if (key === ' ') {
      this.spaceHeld = true;
      return true;
    }
    if (k.ctrl) return this.shortcut(key, k.shift, centre);
    const tool = TOOL_KEYS[key];
    if (tool) {
      this.setTool(tool);
      return true;
    }
    switch (k.key) {
      case 'Delete':
      case 'Backspace':
        return this.deleteSelection();
      case 'Escape':
        this.selection = new Set();
        this.tool = 'select';
        this.changed();
        return true;
      case 'Enter': {
        const only = this.selectedObjects();
        const o = only.length === 1 ? only[0] : undefined;
        if (o && (o.type === 'text' || o.type === 'sticky')) {
          this.editingId = o.id;
          this.changed();
          return true;
        }
        return false;
      }
      case 'ArrowLeft':
      case 'ArrowRight':
      case 'ArrowUp':
      case 'ArrowDown':
        return this.nudge(k.key, k.shift);
      case '+':
      case '=':
        this.zoomBy(1.25, centre);
        return true;
      case '-':
        this.zoomBy(0.8, centre);
        return true;
      case '0':
        this.resetZoom(centre);
        return true;
      case '!':
        this.fitToContent(viewport);
        return true;
      case ']':
        return this.layer(k.shift ? 'front' : 'forward');
      case '[':
        return this.layer(k.shift ? 'back' : 'backward');
      default:
        return false;
    }
  }

  private shortcut(key: string, shift: boolean, centre: Vec): boolean {
    switch (key) {
      case 'z':
        this.history.stopCapturing();
        if (shift) this.history.redo();
        else this.history.undo();
        this.pruneSelection();
        this.changed();
        return true;
      case 'y':
        this.history.redo();
        this.pruneSelection();
        this.changed();
        return true;
      case 'd': {
        if (this.selection.size === 0) return true;
        this.history.stopCapturing();
        this.selection = new Set(this.actions.duplicate(this.selection));
        this.history.stopCapturing();
        this.changed();
        return true;
      }
      case 'g':
        this.history.stopCapturing();
        if (shift) this.actions.ungroup(this.selection);
        else this.actions.group(this.selection);
        this.history.stopCapturing();
        this.changed();
        return true;
      case 'a':
        this.selection = new Set(this.scene.all().map((o) => o.id));
        this.changed();
        return true;
      case '0':
        this.resetZoom(centre);
        return true;
      default:
        return false;
    }
  }

  private deleteSelection(): boolean {
    if (this.selection.size === 0) return false;
    this.history.stopCapturing();
    this.actions.remove(this.selection);
    this.selection = new Set();
    this.history.stopCapturing();
    this.changed();
    return true;
  }

  private nudge(key: string, big: boolean): boolean {
    if (this.selection.size === 0) return false;
    const step = (big ? 10 : 1) / this.camera.zoom;
    const dx = key === 'ArrowLeft' ? -step : key === 'ArrowRight' ? step : 0;
    const dy = key === 'ArrowUp' ? -step : key === 'ArrowDown' ? step : 0;
    this.actions.patch(
      new Map(this.selectedObjects().map((o) => [o.id, { x: o.x + dx, y: o.y + dy }])),
    );
    return true;
  }

  private layer(move: LayerMove): boolean {
    if (this.selection.size === 0) return false;
    this.history.stopCapturing();
    this.actions.reorder(this.selection, move);
    this.history.stopCapturing();
    return true;
  }
}
