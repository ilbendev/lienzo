import { deleteAccountSchema } from '@lienzo/shared';
import type { FastifyInstance } from 'fastify';
import { recordAudit } from '../audit/audit.js';
import { clearSessionCookies } from '../auth/session.js';
import type { Db } from '../db/client.js';
import { verifyPassword } from '../security/passwords.js';
import { POLICIES, lockedForSeconds, recordAttempt, resetAttempts } from '../security/throttle.js';
import { hashForKey } from '../security/tokens.js';

export function registerAccountRoutes(app: FastifyInstance, deps: { db: Db }): void {
  const { db } = deps;

  /** GDPR access/portability: everything the service stores about the caller. */
  app.get('/export', async (request, reply) => {
    const user = await db
      .selectFrom('users')
      .select(['id', 'email', 'display_name', 'created_at'])
      .where('id', '=', request.userId)
      .executeTakeFirstOrThrow();
    const boards = await db
      .selectFrom('board_members as m')
      .innerJoin('boards as b', 'b.id', 'm.board_id')
      .select(['b.id', 'b.name', 'm.role', 'm.created_at'])
      .where('m.user_id', '=', request.userId)
      .execute();
    const audit = await db
      .selectFrom('audit_log')
      .select(['at', 'event', 'ip'])
      .where('user_id', '=', request.userId)
      .orderBy('at', 'desc')
      .limit(1000)
      .execute();
    await recordAudit(db, { event: 'data_exported', userId: request.userId, ip: request.ip });
    return reply.header('Content-Disposition', 'attachment; filename="lienzo-export.json"').send({
      exportedAt: new Date().toISOString(),
      user: {
        id: user.id,
        email: user.email,
        displayName: user.display_name,
        createdAt: user.created_at,
      },
      boards: boards.map((b) => ({ id: b.id, name: b.name, role: b.role, joinedAt: b.created_at })),
      securityEvents: audit,
    });
  });

  /** Erasure. Re-authenticates with the password and shares the login lockout counters. */
  app.post('/delete', async (request, reply) => {
    const parsed = deleteAccountSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'invalid_request' });
    const user = await db
      .selectFrom('users')
      .select(['id', 'email', 'password_hash'])
      .where('id', '=', request.userId)
      .executeTakeFirstOrThrow();
    const acctKey = `login:acct:${hashForKey(user.email)}`;
    const locked = await lockedForSeconds(db, acctKey);
    if (locked > 0)
      return reply
        .header('Retry-After', String(locked))
        .code(429)
        .send({ error: 'too_many_attempts' });

    const valid = await verifyPassword(user.password_hash, parsed.data.password);
    if (!valid) {
      await recordAttempt(db, acctKey, POLICIES.loginAccount);
      return reply.code(401).send({ error: 'invalid_credentials' });
    }

    await db.transaction().execute(async (trx) => {
      // Boards owned by the user go with them; memberships and sessions cascade from the user row.
      await trx
        .deleteFrom('boards')
        .where(
          'id',
          'in',
          trx
            .selectFrom('board_members')
            .select('board_id')
            .where('user_id', '=', user.id)
            .where('role', '=', 'owner'),
        )
        .execute();
      await trx.deleteFrom('users').where('id', '=', user.id).execute();
    });
    await resetAttempts(db, acctKey);
    await recordAudit(db, { event: 'account_deleted', userId: user.id, ip: request.ip });
    clearSessionCookies(reply);
    return reply.code(204).send();
  });
}
