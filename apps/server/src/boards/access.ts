import { can, roleSchema, type Action, type Role } from '@lienzo/shared';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Db } from '../db/client.js';

const uuid = z.uuid();
export const isUuid = (value: unknown): value is string => uuid.safeParse(value).success;

export async function getRole(db: Db, boardId: string, userId: string): Promise<Role | null> {
  const row = await db
    .selectFrom('board_members')
    .select('role')
    .where('board_id', '=', boardId)
    .where('user_id', '=', userId)
    .executeTakeFirst();
  return row ? roleSchema.parse(row.role) : null;
}

/**
 * The single gate for board-scoped routes. Everything is decided from the database, never from
 * what the client claims. Non-members get 404 (not 403) so board ids cannot be probed.
 * Returns the caller's role, or null after having sent the error response.
 */
export async function authorize(
  db: Db,
  request: FastifyRequest,
  reply: FastifyReply,
  boardId: unknown,
  action: Action,
): Promise<Role | null> {
  const role = isUuid(boardId) ? await getRole(db, boardId, request.userId) : null;
  if (!role) {
    await reply.code(404).send({ error: 'not_found' });
    return null;
  }
  if (!can(role, action)) {
    await reply.code(403).send({ error: 'forbidden' });
    return null;
  }
  return role;
}
