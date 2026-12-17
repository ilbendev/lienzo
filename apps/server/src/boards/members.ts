import { can, roleSchema, updateMemberSchema } from '@lienzo/shared';
import type { FastifyInstance } from 'fastify';
import { recordAudit } from '../audit/audit.js';
import type { Db } from '../db/client.js';
import { authorize, getRole, isUuid } from './access.js';

interface MemberParams {
  boardId: string;
  userId: string;
}

export function registerMemberRoutes(
  app: FastifyInstance,
  deps: { db: Db; onMembershipChange: (boardId: string) => Promise<void> },
): void {
  const { db } = deps;

  app.get<{ Params: { boardId: string } }>('/:boardId/members', async (request, reply) => {
    const role = await authorize(db, request, reply, request.params.boardId, 'members:list');
    if (!role) return reply;
    const rows = await db
      .selectFrom('board_members as m')
      .innerJoin('users as u', 'u.id', 'm.user_id')
      .select(['u.id', 'u.display_name', 'u.email', 'm.role', 'm.created_at'])
      .where('m.board_id', '=', request.params.boardId)
      .orderBy('m.created_at')
      .execute();
    const showEmail = can(role, 'members:view_email');
    return reply.send({
      members: rows.map((r) => ({
        userId: r.id,
        displayName: r.display_name,
        role: roleSchema.parse(r.role),
        joinedAt: r.created_at,
        ...(showEmail ? { email: r.email } : {}),
      })),
    });
  });

  app.patch<{ Params: MemberParams }>('/:boardId/members/:userId', async (request, reply) => {
    const role = await authorize(db, request, reply, request.params.boardId, 'members:update_role');
    if (!role) return reply;
    const parsed = updateMemberSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'invalid_request' });
    const targetRole = isUuid(request.params.userId)
      ? await getRole(db, request.params.boardId, request.params.userId)
      : null;
    if (!targetRole) return reply.code(404).send({ error: 'not_found' });
    if (targetRole === 'owner') return reply.code(409).send({ error: 'owner_immutable' });
    await db
      .updateTable('board_members')
      .set({ role: parsed.data.role })
      .where('board_id', '=', request.params.boardId)
      .where('user_id', '=', request.params.userId)
      .execute();
    await recordAudit(db, {
      event: 'member_role_changed',
      userId: request.userId,
      ip: request.ip,
      meta: {
        boardId: request.params.boardId,
        target: request.params.userId,
        from: targetRole,
        to: parsed.data.role,
      },
    });
    await deps.onMembershipChange(request.params.boardId).catch(() => undefined);
    return reply.code(204).send();
  });

  app.delete<{ Params: MemberParams }>('/:boardId/members/:userId', async (request, reply) => {
    const { boardId, userId } = request.params;
    const selfService = userId === request.userId;
    const role = await authorize(
      db,
      request,
      reply,
      boardId,
      selfService ? 'board:read' : 'members:remove',
    );
    if (!role) return reply;
    if (selfService && !can(role, 'members:leave')) {
      return reply.code(409).send({ error: 'owner_cannot_leave' });
    }
    const targetRole = isUuid(userId) ? await getRole(db, boardId, userId) : null;
    if (!targetRole) return reply.code(404).send({ error: 'not_found' });
    if (targetRole === 'owner') return reply.code(409).send({ error: 'owner_immutable' });
    await db
      .deleteFrom('board_members')
      .where('board_id', '=', boardId)
      .where('user_id', '=', userId)
      .execute();
    await recordAudit(db, {
      event: selfService ? 'member_left' : 'member_removed',
      userId: request.userId,
      ip: request.ip,
      meta: { boardId, target: userId },
    });
    await deps.onMembershipChange(boardId).catch(() => undefined);
    return reply.code(204).send();
  });
}
