import { LIMITS, createInviteSchema, inviteRoleSchema, redeemInviteSchema } from '@lienzo/shared';
import type { FastifyInstance } from 'fastify';
import { sql } from 'kysely';
import { recordAudit } from '../audit/audit.js';
import type { Db } from '../db/client.js';
import { POLICIES, lockedForSeconds, recordAttempt } from '../security/throttle.js';
import { hashToken, newOpaqueToken } from '../security/tokens.js';
import { authorize, isUuid } from './access.js';

export function registerInviteRoutes(app: FastifyInstance, deps: { db: Db }): void {
  const { db } = deps;

  app.post<{ Params: { boardId: string } }>('/boards/:boardId/invites', async (request, reply) => {
    const role = await authorize(db, request, reply, request.params.boardId, 'invites:create');
    if (!role) return reply;
    const parsed = createInviteSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'invalid_request' });

    const token = newOpaqueToken();
    const expiresAt = new Date(Date.now() + parsed.data.expiresInHours * 3_600_000);
    const invite = await db.transaction().execute(async (trx) => {
      const active = await trx
        .selectFrom('board_invites')
        .select((eb) => eb.fn.countAll<string>().as('n'))
        .where('board_id', '=', request.params.boardId)
        .where('revoked_at', 'is', null)
        .where('expires_at', '>', sql<Date>`now()`)
        .executeTakeFirstOrThrow();
      if (Number(active.n) >= LIMITS.activeInvitesPerBoard) return null;
      return trx
        .insertInto('board_invites')
        .values({
          board_id: request.params.boardId,
          token_hash: hashToken(token),
          role: parsed.data.role,
          created_by: request.userId,
          expires_at: expiresAt,
          revoked_at: null,
        })
        .returning(['id', 'role', 'expires_at'])
        .executeTakeFirstOrThrow();
    });
    if (!invite) return reply.code(409).send({ error: 'limit_reached' });

    await recordAudit(db, {
      event: 'invite_created',
      userId: request.userId,
      ip: request.ip,
      meta: { boardId: request.params.boardId, inviteId: invite.id, role: invite.role },
    });
    // The raw token is shown exactly once; only its hash is stored.
    return reply.code(201).send({
      invite: {
        id: invite.id,
        role: inviteRoleSchema.parse(invite.role),
        expiresAt: invite.expires_at,
      },
      token,
    });
  });

  app.get<{ Params: { boardId: string } }>('/boards/:boardId/invites', async (request, reply) => {
    const role = await authorize(db, request, reply, request.params.boardId, 'invites:list');
    if (!role) return reply;
    const rows = await db
      .selectFrom('board_invites')
      .select(['id', 'role', 'created_at', 'expires_at', 'revoked_at'])
      .where('board_id', '=', request.params.boardId)
      .orderBy('created_at', 'desc')
      .execute();
    return reply.send({
      invites: rows.map((r) => ({
        id: r.id,
        role: r.role,
        createdAt: r.created_at,
        expiresAt: r.expires_at,
        revoked: r.revoked_at !== null,
      })),
    });
  });

  app.delete<{ Params: { boardId: string; inviteId: string } }>(
    '/boards/:boardId/invites/:inviteId',
    async (request, reply) => {
      const role = await authorize(db, request, reply, request.params.boardId, 'invites:revoke');
      if (!role) return reply;
      // Scoped to the board in the path, so an invite of another board cannot be revoked here.
      const result = isUuid(request.params.inviteId)
        ? await db
            .updateTable('board_invites')
            .set({ revoked_at: new Date() })
            .where('id', '=', request.params.inviteId)
            .where('board_id', '=', request.params.boardId)
            .where('revoked_at', 'is', null)
            .executeTakeFirst()
        : undefined;
      if (!result || result.numUpdatedRows === 0n)
        return reply.code(404).send({ error: 'not_found' });
      await recordAudit(db, {
        event: 'invite_revoked',
        userId: request.userId,
        ip: request.ip,
        meta: { boardId: request.params.boardId, inviteId: request.params.inviteId },
      });
      return reply.code(204).send();
    },
  );

  app.post('/invites/redeem', async (request, reply) => {
    const parsed = redeemInviteSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'invalid_request' });
    const ipKey = `invite:ip:${request.ip}`;
    const locked = await lockedForSeconds(db, ipKey);
    if (locked > 0) {
      await recordAudit(db, {
        event: 'invite_redeem_blocked',
        userId: request.userId,
        ip: request.ip,
      });
      return reply
        .header('Retry-After', String(locked))
        .code(429)
        .send({ error: 'too_many_attempts' });
    }

    type Outcome =
      | { kind: 'invalid' }
      | { kind: 'full' }
      | {
          kind: 'ok';
          inviteId: string;
          boardId: string;
          name: string;
          role: string;
          joined: boolean;
        };
    const outcome = await db.transaction().execute(async (trx): Promise<Outcome> => {
      const invite = await trx
        .selectFrom('board_invites as i')
        .innerJoin('boards as b', 'b.id', 'i.board_id')
        .select(['i.id', 'i.board_id', 'i.role', 'b.name'])
        .where('i.token_hash', '=', hashToken(parsed.data.token))
        .where('i.revoked_at', 'is', null)
        .where('i.expires_at', '>', sql<Date>`now()`)
        .forUpdate('b')
        .executeTakeFirst();
      if (!invite) return { kind: 'invalid' };

      const existing = await trx
        .selectFrom('board_members')
        .select('role')
        .where('board_id', '=', invite.board_id)
        .where('user_id', '=', request.userId)
        .executeTakeFirst();
      // Existing members keep their role: an invite can never promote or demote anyone.
      if (existing) {
        return {
          kind: 'ok',
          inviteId: invite.id,
          boardId: invite.board_id,
          name: invite.name,
          role: existing.role,
          joined: false,
        };
      }
      const members = await trx
        .selectFrom('board_members')
        .select((eb) => eb.fn.countAll<string>().as('n'))
        .where('board_id', '=', invite.board_id)
        .executeTakeFirstOrThrow();
      if (Number(members.n) >= LIMITS.membersPerBoard) return { kind: 'full' };
      await trx
        .insertInto('board_members')
        .values({ board_id: invite.board_id, user_id: request.userId, role: invite.role })
        .execute();
      return {
        kind: 'ok',
        inviteId: invite.id,
        boardId: invite.board_id,
        name: invite.name,
        role: invite.role,
        joined: true,
      };
    });

    if (outcome.kind === 'invalid') {
      await recordAttempt(db, ipKey, POLICIES.inviteRedeemIp);
      await recordAudit(db, {
        event: 'invite_redeem_failed',
        userId: request.userId,
        ip: request.ip,
      });
      return reply.code(404).send({ error: 'invite_invalid' });
    }
    if (outcome.kind === 'full') return reply.code(409).send({ error: 'limit_reached' });

    await recordAudit(db, {
      event: 'invite_redeemed',
      userId: request.userId,
      ip: request.ip,
      meta: { boardId: outcome.boardId, inviteId: outcome.inviteId, joined: outcome.joined },
    });
    return reply.send({ board: { id: outcome.boardId, name: outcome.name, role: outcome.role } });
  });
}
