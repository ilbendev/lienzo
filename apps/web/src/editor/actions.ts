import { DOC_LIMITS, parseObject, type BoardObject, type ObjectType } from '@lienzo/shared';
import * as Y from 'yjs';
import type { Scene } from './scene.js';

/** Every local edit uses this origin, so the undo manager only ever reverts the user's own work. */
export const LOCAL_ORIGIN = 'local-edit';

export function createHistory(objects: Y.Map<unknown>): Y.UndoManager {
  return new Y.UndoManager(objects, {
    trackedOrigins: new Set([LOCAL_ORIGIN]),
    captureTimeout: 400,
  });
}

export type NewObject = Partial<Omit<BoardObject, 'id'>> & Pick<BoardObject, 'type'>;
export type Patch = Partial<Omit<BoardObject, 'id' | 'type'>>;
export type LayerMove = 'front' | 'back' | 'forward' | 'backward';

/** All document mutations. Values are validated before they are written. */
export class Actions {
  /** False for viewers: every mutation becomes a no-op (the server enforces this too). */
  writable = true;

  constructor(
    private readonly doc: Y.Doc,
    private readonly objects: Y.Map<unknown>,
    private readonly scene: Scene,
  ) {}

  private transact(fn: () => void): void {
    if (this.writable) this.doc.transact(fn, LOCAL_ORIGIN);
  }

  get canCreate(): boolean {
    return this.objects.size < DOC_LIMITS.maxObjects;
  }

  create(input: NewObject): string | null {
    if (!this.writable || !this.canCreate) return null;
    const id = crypto.randomUUID();
    const candidate = parseObject({
      x: 0,
      y: 0,
      w: 0,
      h: 0,
      z: this.scene.maxZ() + 1,
      ...input,
      id,
    });
    if (!candidate) return null;
    this.transact(() => {
      this.objects.set(id, new Y.Map(Object.entries(candidate)));
    });
    return id;
  }

  /** Writes only the properties that actually change. Invalid results are dropped. */
  patch(patches: ReadonlyMap<string, Patch>): void {
    this.transact(() => {
      for (const [id, patch] of patches) {
        const current = this.scene.get(id);
        const target = this.objects.get(id);
        if (!current || !(target instanceof Y.Map)) continue;
        const next = parseObject({ ...current, ...patch });
        if (!next) continue;
        for (const key of Object.keys(patch) as (keyof Patch)[]) {
          if (next[key] !== current[key]) target.set(key, next[key]);
        }
      }
    });
  }

  patchOne(id: string, patch: Patch): void {
    this.patch(new Map([[id, patch]]));
  }

  remove(ids: Iterable<string>): void {
    this.transact(() => {
      for (const id of ids) this.objects.delete(id);
    });
  }

  /** Copies the objects slightly offset; groups are copied as new groups. Returns the new ids. */
  duplicate(ids: Iterable<string>): string[] {
    const sources = [...ids].map((id) => this.scene.get(id)).filter((o): o is BoardObject => !!o);
    const newGroups = new Map<string, string>();
    const created: string[] = [];
    let z = this.scene.maxZ();
    this.transact(() => {
      for (const o of sources.sort((a, b) => a.z - b.z)) {
        if (!this.canCreate) break;
        const id = crypto.randomUUID();
        let group: string | null = null;
        if (o.group) {
          group = newGroups.get(o.group) ?? crypto.randomUUID();
          newGroups.set(o.group, group);
        }
        z += 1;
        const copy = parseObject({ ...o, id, x: o.x + 16, y: o.y + 16, z, group });
        if (!copy) continue;
        this.objects.set(id, new Y.Map(Object.entries(copy)));
        created.push(id);
      }
    });
    return created;
  }

  group(ids: Iterable<string>): void {
    const list = [...ids];
    if (list.length < 2) return;
    const group = crypto.randomUUID();
    this.patch(new Map(list.map((id) => [id, { group }])));
  }

  ungroup(ids: Iterable<string>): void {
    this.patch(new Map([...ids].map((id) => [id, { group: null }])));
  }

  setText(id: string, text: string): void {
    this.patchOne(id, { text: text.slice(0, DOC_LIMITS.maxTextLength) });
  }

  /** Changes stacking order; relative order inside the moved set is preserved. */
  reorder(ids: Iterable<string>, move: LayerMove): void {
    const selected = new Set(ids);
    const all = this.scene.all();
    const moving = all.filter((o) => selected.has(o.id));
    if (moving.length === 0) return;
    const patches = new Map<string, Patch>();
    if (move === 'front' || move === 'back') {
      const base = move === 'front' ? this.scene.maxZ() : this.scene.minZ() - moving.length - 1;
      moving.forEach((o, i) => patches.set(o.id, { z: base + 1 + i }));
    } else {
      const others = all.filter((o) => !selected.has(o.id));
      const topSelected = all.findLastIndex((o) => selected.has(o.id));
      const bottomSelected = all.findIndex((o) => selected.has(o.id));
      if (move === 'forward') {
        const neighbour = all.slice(topSelected + 1).find((o) => !selected.has(o.id));
        if (!neighbour) return;
        const after = others.find(
          (o) => o.z > neighbour.z || (o.z === neighbour.z && o.id > neighbour.id),
        );
        const upper = after ? after.z : neighbour.z + 1;
        moving.forEach((o, i) =>
          patches.set(o.id, {
            z: neighbour.z + ((upper - neighbour.z) * (i + 1)) / (moving.length + 1),
          }),
        );
      } else {
        const below = all.slice(0, bottomSelected).findLast((o) => !selected.has(o.id));
        if (!below) return;
        const lower = others.findLast((o) => o.z < below.z);
        const floor = lower ? lower.z : below.z - 1;
        moving.forEach((o, i) =>
          patches.set(o.id, { z: floor + ((below.z - floor) * (i + 1)) / (moving.length + 1) }),
        );
      }
    }
    this.patch(patches);
  }
}

export type { ObjectType };
