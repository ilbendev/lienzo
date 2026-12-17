import { WS_TICKET_TTL_SECONDS } from '@lienzo/shared';
import type { FastifyInstance } from 'fastify';
import { authorize } from '../boards/access.js';
import type { Db } from '../db/client.js';
import type { RealtimeLimits } from './config.js';
import { issueTicket } from './tickets.js';

export function registerRealtimeRoutes(
  app: FastifyInstance,
  deps: { db: Db; limits: RealtimeLimits },
): void {
  /** Step one of the handshake: an authenticated HTTPS call that returns a one-time ticket. */
  app.post<{ Params: { boardId: string } }>('/:boardId/ws-ticket', async (request, reply) => {
    const role = await authorize(deps.db, request, reply, request.params.boardId, 'doc:read');
    if (!role) return reply;
    const ticket = await issueTicket(
      deps.db,
      request.userId,
      request.params.boardId,
      deps.limits.maxLiveTicketsPerUser,
    );
    if (!ticket)
      return reply.header('Retry-After', '30').code(429).send({ error: 'too_many_attempts' });
    return reply.send({ ticket, expiresInSeconds: WS_TICKET_TTL_SECONDS, role });
  });
}
