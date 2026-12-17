import { LIMITS, createBoardSchema, renameBoardSchema, roleSchema } from '@lienzo/shared';
import type { FastifyInstance } from 'fastify';
import { recordAudit } from '../audit/audit.js';
import type { Db } from '../db/client.js';
import { authorize } from './access.js';

interface BoardParams {
  boardId: string;
}

export function registerBoardRoutes(
  app: FastifyInstance,
  deps: { db: Db; onMembershipChange: (boardId: string) => Promise<void> },
): void {
  const { db } = deps;

  app.post('/', async (request, reply) => {
    const parsed = createBoardSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'invalid_request' });

    const board = await db.transaction().execute(async (trx) => {
      const owned = await trx
        .selectFrom('board_members')
        .select((eb) => eb.fn.countAll<string>().as('n'))
        .where('user_id', '=', request.userId)
        .where('role', '=', 'owner')
        .executeTakeFirstOrThrow();
      if (Number(owned.n) >= LIMITS.boardsOwnedPerUser) return null;
      const created = await trx
        .insertInto('boards')
        .values({ name: parsed.data.name })
        .returning(['id', 'name', 'created_at'])
        .executeTakeFirstOrThrow();
      await trx
        .insertInto('board_members')
        .values({ board_id: created.id, user_id: request.userId, role: 'owner' })
        .execute();
      return created;
    });
    if (!board) return reply.code(409).send({ error: 'limit_reached' });

    await recordAudit(db, {
      event: 'board_created',
      userId: request.userId,
      ip: request.ip,
      meta: { boardId: board.id },
    });
    return reply.code(201).send({
      board: { id: board.id, name: board.name, role: 'owner', createdAt: board.created_at },
    });
  });

  app.get('/', async (request, reply) => {
    const rows = await db
      .selectFrom('board_members as m')
      .innerJoin('boards as b', 'b.id', 'm.board_id')
      .select(['b.id', 'b.name', 'b.created_at', 'm.role'])
      .where('m.user_id', '=', request.userId)
      .orderBy('b.created_at', 'desc')
      .execute();
    return reply.send({
      boards: rows.map((r) => ({
        id: r.id,
        name: r.name,
        role: roleSchema.parse(r.role),
        createdAt: r.created_at,
      })),
    });
  });

  app.get<{ Params: BoardParams }>('/:boardId', async (request, reply) => {
    const role = await authorize(db, request, reply, request.params.boardId, 'board:read');
    if (!role) return reply;
    const board = await db
      .selectFrom('boards')
      .select(['id', 'name', 'created_at'])
      .where('id', '=', request.params.boardId)
      .executeTakeFirstOrThrow();
    return reply.send({
      board: { id: board.id, name: board.name, role, createdAt: board.created_at },
    });
  });

  app.patch<{ Params: BoardParams }>('/:boardId', async (request, reply) => {
    const role = await authorize(db, request, reply, request.params.boardId, 'board:rename');
    if (!role) return reply;
    const parsed = renameBoardSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'invalid_request' });
    const board = await db
      .updateTable('boards')
      .set({ name: parsed.data.name })
      .where('id', '=', request.params.boardId)
      .returning(['id', 'name', 'created_at'])
      .executeTakeFirstOrThrow();
    await recordAudit(db, {
      event: 'board_renamed',
      userId: request.userId,
      ip: request.ip,
      meta: { boardId: board.id },
    });
    return reply.send({
      board: { id: board.id, name: board.name, role, createdAt: board.created_at },
    });
  });

  app.delete<{ Params: BoardParams }>('/:boardId', async (request, reply) => {
    const role = await authorize(db, request, reply, request.params.boardId, 'board:delete');
    if (!role) return reply;
    await db.deleteFrom('boards').where('id', '=', request.params.boardId).execute();
    // Close open sockets right away; the periodic check is only the backstop.
    await deps.onMembershipChange(request.params.boardId).catch(() => undefined);
    await recordAudit(db, {
      event: 'board_deleted',
      userId: request.userId,
      ip: request.ip,
      meta: { boardId: request.params.boardId },
    });
    return reply.code(204).send();
  });
}
