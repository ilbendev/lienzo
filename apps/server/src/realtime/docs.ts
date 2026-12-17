import { DOC_KEYS, parseObject, type BoardObject } from '@lienzo/shared';
import type { FastifyBaseLogger } from 'fastify';
import { sql } from 'kysely';
import * as Y from 'yjs';
import type { Db } from '../db/client.js';
import type { RealtimeLimits } from './config.js';

const LOAD = Symbol('load');
const SERVER = Symbol('server');

export type ApplyResult = 'ok' | 'bad' | 'too_big' | 'too_many_objects';

export interface Listener {
  sendUpdate(update: Uint8Array): void;
}

/** One live document: the in-memory Y.Doc, its connections and its write-behind buffer. */
export class DocEntry {
  readonly doc = new Y.Doc();
  readonly listeners = new Set<Listener>();
  closing: Promise<void> | null = null;
  bytes = 0;
  /** True once anything changed since the document was loaded. */
  dirty = false;
  private pending: Uint8Array[] = [];
  private flushTimer: NodeJS.Timeout | null = null;
  private rowsSinceCompact = 0;
  private lastCompact = Date.now();
  private flushing: Promise<void> = Promise.resolve();

  constructor(
    readonly boardId: string,
    private readonly db: Db,
    private readonly limits: RealtimeLimits,
    private readonly log: FastifyBaseLogger,
  ) {
    this.doc.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin === LOAD) return;
      this.dirty = true;
      this.pending.push(update);
      this.scheduleFlush();
      for (const listener of this.listeners) {
        if (listener !== origin) listener.sendUpdate(update);
      }
    });
  }

  get objectCount(): number {
    return this.doc.getMap(DOC_KEYS.objects).size;
  }

  /** Every valid object, parsed. Invalid entries are left out, so snapshots only hold clean data. */
  snapshotObjects(): Record<string, BoardObject> {
    const out: Record<string, BoardObject> = {};
    for (const [key, value] of this.doc.getMap(DOC_KEYS.objects)) {
      if (!(value instanceof Y.Map)) continue;
      const parsed = parseObject(value.toJSON());
      if (parsed?.id === key) out[key] = parsed;
    }
    return out;
  }

  /**
   * Makes the live objects equal to a snapshot through a normal transaction, so connected clients
   * receive it as an ordinary update and nothing is lost from the CRDT history.
   */
  restoreObjects(data: Record<string, BoardObject>): void {
    const objects = this.doc.getMap(DOC_KEYS.objects);
    this.doc.transact(() => {
      for (const key of [...objects.keys()]) {
        if (!(key in data)) objects.delete(key);
      }
      for (const [id, obj] of Object.entries(data)) {
        const props = Object.entries(obj);
        const existing = objects.get(id);
        if (!(existing instanceof Y.Map)) {
          objects.set(id, new Y.Map(props));
          continue;
        }
        for (const [k, v] of props) {
          if (JSON.stringify(existing.get(k)) !== JSON.stringify(v)) existing.set(k, v);
        }
        for (const k of [...existing.keys()]) {
          if (!(k in obj)) existing.delete(k);
        }
      }
    }, SERVER);
  }

  async load(): Promise<void> {
    const state = await this.db
      .selectFrom('ydoc_state')
      .select('state')
      .where('board_id', '=', this.boardId)
      .executeTakeFirst();
    const updates = await this.db
      .selectFrom('ydoc_updates')
      .select('update')
      .where('board_id', '=', this.boardId)
      .orderBy('id')
      .execute();
    this.doc.getMap(DOC_KEYS.objects);
    const chunks = [...(state ? [state.state] : []), ...updates.map((row) => row.update)];
    this.bytes = chunks.reduce((total, chunk) => total + chunk.byteLength, 0);
    for (const chunk of chunks) {
      try {
        Y.applyUpdate(this.doc, chunk, LOAD);
      } catch (error) {
        // A damaged stored update must not make the whole board unreadable.
        this.log.error({ err: error, boardId: this.boardId }, 'skipping unreadable stored update');
      }
    }
    this.rowsSinceCompact = updates.length;
  }

  /** Validates and applies an update from a connection. Never throws. */
  apply(update: Uint8Array, origin: Listener): ApplyResult {
    if (this.bytes + update.byteLength > this.limits.maxDocBytes) return 'too_big';
    try {
      Y.decodeUpdate(update);
    } catch {
      return 'bad';
    }
    const objects = this.doc.getMap(DOC_KEYS.objects);
    const added: string[] = [];
    const observer = (event: Y.YMapEvent<unknown>, tr: Y.Transaction): void => {
      if (tr.origin !== origin) return;
      for (const [key, change] of event.changes.keys) {
        if (change.action === 'add') added.push(key);
      }
    };
    objects.observe(observer);
    try {
      Y.applyUpdate(this.doc, update, origin);
    } catch {
      return 'bad';
    } finally {
      objects.unobserve(observer);
    }
    // Updates that depend on state the server never saw would sit in memory forever.
    if (this.doc.store.pendingStructs !== null || this.doc.store.pendingDs !== null) {
      this.doc.store.pendingStructs = null;
      this.doc.store.pendingDs = null;
      return 'bad';
    }
    this.bytes += update.byteLength;
    if (objects.size > this.limits.maxObjects) {
      // Undo exactly what this update added so the shared document stays within the limit.
      this.doc.transact(() => {
        for (const key of added) objects.delete(key);
      }, SERVER);
      return 'too_many_objects';
    }
    return 'ok';
  }

  private scheduleFlush(): void {
    this.flushTimer ??= setTimeout(() => {
      this.flushTimer = null;
      void this.flush();
    }, this.limits.flushMs);
    this.flushTimer.unref();
  }

  /** Writes buffered updates as a single row. */
  flush(): Promise<void> {
    this.flushing = this.flushing.then(async () => {
      if (this.flushTimer) {
        clearTimeout(this.flushTimer);
        this.flushTimer = null;
      }
      if (this.pending.length === 0) return;
      const batch = this.pending;
      this.pending = [];
      try {
        await this.db
          .insertInto('ydoc_updates')
          .values({ board_id: this.boardId, update: Buffer.from(Y.mergeUpdates(batch)) })
          .execute();
        this.rowsSinceCompact += 1;
        const due =
          this.rowsSinceCompact >= this.limits.compactEveryUpdates ||
          (this.rowsSinceCompact > 0 &&
            Date.now() - this.lastCompact > this.limits.compactIntervalMs);
        if (due) await this.compact();
      } catch (error) {
        const code = (error as { code?: string }).code;
        if (code === '23503') return; // the board was deleted: nothing left to persist
        this.pending = [...batch, ...this.pending];
        this.log.error({ err: error, boardId: this.boardId }, 'failed to persist document update');
        this.scheduleFlush();
      }
    });
    return this.flushing;
  }

  /** Folds the stored updates into one state, dropping deleted content. */
  async compact(): Promise<void> {
    await this.db.transaction().execute(async (trx) => {
      await sql`SELECT pg_advisory_xact_lock(hashtextextended(${this.boardId}, 0))`.execute(trx);
      const state = await trx
        .selectFrom('ydoc_state')
        .select('state')
        .where('board_id', '=', this.boardId)
        .executeTakeFirst();
      const updates = await trx
        .selectFrom('ydoc_updates')
        .select(['id', 'update'])
        .where('board_id', '=', this.boardId)
        .orderBy('id')
        .execute();
      if (updates.length === 0) return;
      const scratch = new Y.Doc();
      if (state) Y.applyUpdate(scratch, state.state);
      for (const row of updates) Y.applyUpdate(scratch, row.update);
      const merged = Buffer.from(Y.encodeStateAsUpdate(scratch));
      scratch.destroy();
      const lastId = updates[updates.length - 1]?.id ?? '0';
      await trx
        .insertInto('ydoc_state')
        .values({ board_id: this.boardId, state: merged })
        .onConflict((oc) =>
          oc.column('board_id').doUpdateSet({ state: merged, updated_at: sql<Date>`now()` }),
        )
        .execute();
      await trx
        .deleteFrom('ydoc_updates')
        .where('board_id', '=', this.boardId)
        .where('id', '<=', lastId)
        .execute();
      this.bytes = merged.byteLength;
    });
    this.rowsSinceCompact = 0;
    this.lastCompact = Date.now();
  }

  async persistAndCompact(): Promise<void> {
    await this.flush();
    if (this.rowsSinceCompact > 0) {
      try {
        await this.compact();
      } catch (error) {
        this.log.error({ err: error, boardId: this.boardId }, 'compaction failed');
      }
    }
  }
}

export class DocManager {
  private readonly entries = new Map<string, DocEntry>();
  private readonly loading = new Map<string, Promise<DocEntry>>();

  constructor(
    private readonly db: Db,
    private readonly limits: RealtimeLimits,
    private readonly log: FastifyBaseLogger,
    private readonly onIdle: (entry: DocEntry) => Promise<void> = () => Promise.resolve(),
  ) {}

  /** Runs something against a board's live document, loading and releasing it as needed. */
  async withEntry<T>(boardId: string, fn: (entry: DocEntry) => T | Promise<T>): Promise<T> {
    const holder: Listener = { sendUpdate: () => undefined };
    const entry = await this.open(boardId, holder);
    try {
      return await fn(entry);
    } finally {
      this.release(entry, holder);
    }
  }

  activeBoardIds(): string[] {
    return [...this.entries.keys()];
  }

  async open(boardId: string, listener: Listener): Promise<DocEntry> {
    let entry = this.entries.get(boardId);
    if (!entry) {
      let pending = this.loading.get(boardId);
      if (!pending) {
        pending = (async () => {
          const created = new DocEntry(boardId, this.db, this.limits, this.log);
          await created.load();
          this.entries.set(boardId, created);
          return created;
        })().finally(() => this.loading.delete(boardId));
        this.loading.set(boardId, pending);
      }
      entry = await pending;
    }
    entry.listeners.add(listener);
    return entry;
  }

  release(entry: DocEntry, listener: Listener): void {
    entry.listeners.delete(listener);
    if (entry.listeners.size > 0 || entry.closing) return;
    entry.closing = entry
      .persistAndCompact()
      .catch((error: unknown) => this.log.error({ err: error }, 'failed to close document'))
      .then(() => this.onIdle(entry))
      .catch((error: unknown) => this.log.error({ err: error }, 'idle hook failed'))
      .then(() => {
        entry.closing = null;
        if (entry.listeners.size === 0) {
          this.entries.delete(entry.boardId);
          entry.doc.destroy();
        }
      });
  }

  async shutdown(): Promise<void> {
    await Promise.all([...this.entries.values()].map((entry) => entry.persistAndCompact()));
  }
}
