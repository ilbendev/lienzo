import { LIMITS, boardObjectSchema, createVersionSchema, type BoardObject } from '@lienzo/shared';
import type { FastifyInstance } from 'fastify';
import { sql } from 'kysely';
import { z } from 'zod';
import { recordAudit } from '../audit/audit.js';
import type { Db } from '../db/client.js';
import { authorize, isUuid } from './access.js';

export type Snapshot = Record<string, BoardObject>;

/** What the versions API needs from the realtime layer. */
export interface LiveBoards {
  snapshot(boardId: string): Promise<Snapshot>;
  restore(boardId: string, data: Snapshot): Promise<void>;
}

const storedSchema = z.record(z.string(), boardObjectSchema);

/**
 * Stores a snapshot. At the per-board limit the oldest automatic one is dropped; if every stored
 * version is a named one the caller gets `limit` and nothing is deleted.
 */
export async function createVersion(
  db: Db,
  input: { boardId: string; userId: string | null; label: string; auto: boolean; data: Snapshot },
): Promise<{ id: string } | 'limit'> {
  return db.transaction().execute(async (trx) => {
    await sql`SELECT pg_advisory_xact_lock(hashtextextended(${`versions:${input.boardId}`}, 0))`.execute(
      trx,
    );
    const rows = await trx
      .selectFrom('board_versions')
      .select(['id', 'auto'])
      .where('board_id', '=', input.boardId)
      .orderBy('created_at')
      .execute();
    if (rows.length >= LIMITS.versionsPerBoard) {
      const oldestAuto = rows.find((r) => r.auto);
      if (!oldestAuto) return 'limit';
      await trx.deleteFrom('board_versions').where('id', '=', oldestAuto.id).execute();
    }
    const created = await trx
      .insertInto('board_versions')
      .values({
        board_id: input.boardId,
        created_by: input.userId,
        label: input.label,
        auto: input.auto,
        object_count: Object.keys(input.data).length,
        data: JSON.stringify(input.data),
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    return created;
  });
}

/** Whether the board already has a snapshot newer than the given number of seconds. */
export async function hasRecentVersion(db: Db, boardId: string, seconds: number): Promise<boolean> {
  const row = await db
    .selectFrom('board_versions')
    .select('id')
    .where('board_id', '=', boardId)
    .where('created_at', '>', sql<Date>`now() - make_interval(secs => ${seconds})`)
    .limit(1)
    .executeTakeFirst();
  return row !== undefined;
}

export function registerVersionRoutes(
  app: FastifyInstance,
  deps: { db: Db; live: LiveBoards },
): void {
  const { db, live } = deps;

  app.get<{ Params: { boardId: string } }>('/:boardId/versions', async (request, reply) => {
    const role = await authorize(db, request, reply, request.params.boardId, 'doc:read');
    if (!role) return reply;
    const rows = await db
      .selectFrom('board_versions as v')
      .leftJoin('users as u', 'u.id', 'v.created_by')
      .select(['v.id', 'v.label', 'v.auto', 'v.object_count', 'v.created_at', 'u.display_name'])
      .where('v.board_id', '=', request.params.boardId)
      .orderBy('v.created_at', 'desc')
      .execute();
    return reply.send({
      versions: rows.map((r) => ({
        id: r.id,
        label: r.label,
        auto: r.auto,
        objectCount: r.object_count,
        createdAt: r.created_at,
        createdBy: r.display_name,
      })),
    });
  });

  app.post<{ Params: { boardId: string } }>('/:boardId/versions', async (request, reply) => {
    const role = await authorize(db, request, reply, request.params.boardId, 'versions:create');
    if (!role) return reply;
    const parsed = createVersionSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'invalid_request' });
    const data = await live.snapshot(request.params.boardId);
    const created = await createVersion(db, {
      boardId: request.params.boardId,
      userId: request.userId,
      label: parsed.data.label,
      auto: false,
      data,
    });
    if (created === 'limit') return reply.code(409).send({ error: 'limit_reached' });
    await recordAudit(db, {
      event: 'version_created',
      userId: request.userId,
      ip: request.ip,
      meta: { boardId: request.params.boardId, versionId: created.id },
    });
    return reply
      .code(201)
      .send({ version: { id: created.id, objectCount: Object.keys(data).length } });
  });

  app.post<{ Params: { boardId: string; versionId: string } }>(
    '/:boardId/versions/:versionId/restore',
    async (request, reply) => {
      const { boardId, versionId } = request.params;
      const role = await authorize(db, request, reply, boardId, 'versions:restore');
      if (!role) return reply;
      // The id must belong to this board: a version id from another board is simply not found.
      const row = isUuid(versionId)
        ? await db
            .selectFrom('board_versions')
            .select('data')
            .where('id', '=', versionId)
            .where('board_id', '=', boardId)
            .executeTakeFirst()
        : undefined;
      if (!row) return reply.code(404).send({ error: 'not_found' });
      const stored = storedSchema.safeParse(row.data);
      if (!stored.success) return reply.code(409).send({ error: 'version_unreadable' });
      // Keep the way back: whatever is on the board right now becomes an automatic snapshot.
      const before = await createVersion(db, {
        boardId,
        userId: request.userId,
        label: 'Antes de restaurar',
        auto: true,
        data: await live.snapshot(boardId),
      });
      if (before === 'limit') return reply.code(409).send({ error: 'limit_reached' });
      await live.restore(boardId, stored.data);
      await recordAudit(db, {
        event: 'version_restored',
        userId: request.userId,
        ip: request.ip,
        meta: { boardId, versionId },
      });
      return reply.code(204).send();
    },
  );

  app.delete<{ Params: { boardId: string; versionId: string } }>(
    '/:boardId/versions/:versionId',
    async (request, reply) => {
      const { boardId, versionId } = request.params;
      const role = await authorize(db, request, reply, boardId, 'versions:delete');
      if (!role) return reply;
      const result = isUuid(versionId)
        ? await db
            .deleteFrom('board_versions')
            .where('id', '=', versionId)
            .where('board_id', '=', boardId)
            .executeTakeFirst()
        : undefined;
      if (!result || result.numDeletedRows === 0n)
        return reply.code(404).send({ error: 'not_found' });
      await recordAudit(db, {
        event: 'version_deleted',
        userId: request.userId,
        ip: request.ip,
        meta: { boardId, versionId },
      });
      return reply.code(204).send();
    },
  );
}
