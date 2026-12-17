import { parseObject, type BoardObject } from '@lienzo/shared';
import RBush from 'rbush';
import * as Y from 'yjs';
import { hitObject, objectBounds, type Rect, type Vec } from './geometry.js';

interface Item {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  id: string;
}

const byLayer = (a: BoardObject, b: BoardObject): number => a.z - b.z || (a.id < b.id ? -1 : 1);

/**
 * Parsed, validated, spatially indexed view of the shared objects map. Everything the renderer and
 * the hit-testing code reads comes from here, so Yjs data is parsed once per change, never per frame.
 */
export class Scene {
  private readonly objects = new Map<string, BoardObject>();
  private readonly items = new Map<string, Item>();
  private readonly index = new RBush<Item>();
  private sorted: BoardObject[] | null = null;
  /** Bumps on every change; the renderer uses it to know when to redraw. */
  version = 0;
  onChange: (() => void) | null = null;

  constructor(private readonly source: Y.Map<unknown>) {
    this.rebuild();
    this.source.observeDeep(this.handleEvents);
  }

  destroy(): void {
    this.source.unobserveDeep(this.handleEvents);
    this.onChange = null;
  }

  get size(): number {
    return this.objects.size;
  }

  get(id: string): BoardObject | undefined {
    return this.objects.get(id);
  }

  /** All objects from back to front. */
  all(): readonly BoardObject[] {
    this.sorted ??= [...this.objects.values()].sort(byLayer);
    return this.sorted;
  }

  maxZ(): number {
    let max = 0;
    for (const o of this.objects.values()) max = Math.max(max, o.z);
    return max;
  }

  minZ(): number {
    let min = 0;
    for (const o of this.objects.values()) min = Math.min(min, o.z);
    return min;
  }

  /** Objects whose bounds touch `area`, back to front. */
  query(area: Rect): BoardObject[] {
    const found = this.index.search({
      minX: area.x,
      minY: area.y,
      maxX: area.x + area.w,
      maxY: area.y + area.h,
    });
    const result: BoardObject[] = [];
    for (const item of found) {
      const o = this.objects.get(item.id);
      if (o) result.push(o);
    }
    return result.sort(byLayer);
  }

  /** Topmost object under `point`, or undefined. */
  hit(point: Vec, tolerance: number): BoardObject | undefined {
    const candidates = this.query({
      x: point.x - tolerance,
      y: point.y - tolerance,
      w: tolerance * 2,
      h: tolerance * 2,
    });
    for (let i = candidates.length - 1; i >= 0; i -= 1) {
      const o = candidates[i];
      if (o && hitObject(o, point, tolerance)) return o;
    }
    return undefined;
  }

  /** Ids of the objects sharing a group with `id` (or just `id`). */
  groupOf(id: string): string[] {
    const o = this.objects.get(id);
    if (!o?.group) return [id];
    return [...this.objects.values()].filter((x) => x.group === o.group).map((x) => x.id);
  }

  private readRaw(id: string): unknown {
    const value = this.source.get(id);
    return value instanceof Y.Map ? value.toJSON() : value;
  }

  private store(id: string): void {
    const old = this.items.get(id);
    if (old) {
      this.index.remove(old);
      this.items.delete(id);
    }
    const parsed = parseObject(this.readRaw(id));
    // The key is the identity: an object that claims another id is ignored.
    if (!parsed || parsed.id !== id) {
      this.objects.delete(id);
      return;
    }
    this.objects.set(id, parsed);
    const b = objectBounds(parsed);
    const item: Item = { minX: b.x, minY: b.y, maxX: b.x + b.w, maxY: b.y + b.h, id };
    this.items.set(id, item);
    this.index.insert(item);
  }

  private rebuild(): void {
    this.objects.clear();
    this.items.clear();
    this.index.clear();
    const items: Item[] = [];
    for (const id of this.source.keys()) {
      const parsed = parseObject(this.readRaw(id));
      if (!parsed || parsed.id !== id) continue;
      this.objects.set(id, parsed);
      const b = objectBounds(parsed);
      const item: Item = { minX: b.x, minY: b.y, maxX: b.x + b.w, maxY: b.y + b.h, id };
      this.items.set(id, item);
      items.push(item);
    }
    this.index.load(items);
    this.sorted = null;
    this.version += 1;
  }

  private readonly handleEvents = (events: Y.YEvent<Y.AbstractType<Y.YEvent<never>>>[]): void => {
    const ids = new Set<string>();
    for (const event of events) {
      if ((event.target as unknown) === this.source) {
        for (const key of (event as unknown as Y.YMapEvent<unknown>).keysChanged as Set<string>)
          ids.add(key);
      } else {
        const id = event.path[0];
        if (typeof id === 'string') ids.add(id);
      }
    }
    for (const id of ids) this.store(id);
    this.sorted = null;
    this.version += 1;
    this.onChange?.();
  };
}
