import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Db } from '../db/client.js';
import { authenticate } from './session.js';

declare module 'fastify' {
  interface FastifyRequest {
    /** Set by `requireAuth`; empty string on unauthenticated routes. */
    userId: string;
  }
}

/**
 * preHandler for protected routes. Besides the token signature it checks that the account still
 * exists, so deleting an account takes effect immediately for REST calls.
 */
export function requireAuth(deps: { db: Db; jwtSecret: string }) {
  return async (
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<FastifyReply | undefined> => {
    const userId = await authenticate(request, deps.jwtSecret);
    const exists = userId
      ? await deps.db.selectFrom('users').select('id').where('id', '=', userId).executeTakeFirst()
      : undefined;
    if (!userId || !exists) return reply.code(401).send({ error: 'unauthorized' });
    request.userId = userId;
    return undefined;
  };
}
