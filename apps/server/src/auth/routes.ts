import { loginSchema, registerSchema, type PublicUser } from '@lienzo/shared';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { recordAudit } from '../audit/audit.js';
import type { Env } from '../config/env.js';
import type { Db } from '../db/client.js';
import {
  checkPasswordPolicy,
  dummyHash,
  hashPassword,
  verifyPassword,
} from '../security/passwords.js';
import {
  POLICIES,
  lockedForSeconds,
  recordAttempt,
  resetAttempts,
  type ThrottlePolicy,
} from '../security/throttle.js';
import { hashForKey, hashToken } from '../security/tokens.js';
import { REFRESH_COOKIE, authenticate, clearSessionCookies, startSession } from './session.js';

const toPublic = (row: { id: string; email: string; display_name: string }): PublicUser => ({
  id: row.id,
  email: row.email,
  displayName: row.display_name,
});

function tooMany(reply: FastifyReply, retryAfter: number): FastifyReply {
  return reply
    .header('Retry-After', String(retryAfter))
    .code(429)
    .send({ error: 'too_many_attempts' });
}

export function registerAuthRoutes(app: FastifyInstance, deps: { db: Db; env: Env }): void {
  const { db, env } = deps;

  async function maxLock(keys: string[]): Promise<number> {
    const secs = await Promise.all(keys.map((key) => lockedForSeconds(db, key)));
    return Math.max(0, ...secs);
  }
  async function hitAll(entries: [string, ThrottlePolicy][]): Promise<void> {
    await Promise.all(entries.map(([key, policy]) => recordAttempt(db, key, policy)));
  }

  app.post('/register', async (request, reply) => {
    const parsed = registerSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'invalid_request' });
    const { email, displayName, password } = parsed.data;
    const emailKey = hashForKey(email);
    const keys = [`register:ip:${request.ip}`, `register:acct:${emailKey}`];

    const locked = await maxLock(keys);
    if (locked > 0) {
      await recordAudit(db, { event: 'register_blocked', ip: request.ip });
      return tooMany(reply, locked);
    }
    await hitAll([
      [keys[0] ?? '', POLICIES.registerIp],
      [keys[1] ?? '', POLICIES.registerAccount],
    ]);

    const problem = checkPasswordPolicy(password, { email, displayName });
    if (problem) return reply.code(400).send({ error: 'weak_password', reason: problem });

    // Hash before touching the table so "email taken" costs the same as success.
    const passwordHash = await hashPassword(password);
    const user = await db
      .insertInto('users')
      .values({ email, display_name: displayName, password_hash: passwordHash })
      .onConflict((oc) => oc.column('email').doNothing())
      .returning(['id', 'email', 'display_name'])
      .executeTakeFirst();
    if (!user) return reply.code(409).send({ error: 'registration_failed' });

    await startSession(db, reply, env.JWT_ACCESS_SECRET, user.id);
    await recordAudit(db, { event: 'register', userId: user.id, ip: request.ip });
    return reply.code(201).send({ user: toPublic(user) });
  });

  app.post('/login', async (request, reply) => {
    const parsed = loginSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'invalid_request' });
    const { email, password } = parsed.data;
    const ipKey = `login:ip:${request.ip}`;
    const acctKey = `login:acct:${hashForKey(email)}`;

    const locked = await maxLock([ipKey, acctKey]);
    if (locked > 0) {
      await recordAudit(db, { event: 'login_blocked', ip: request.ip });
      return tooMany(reply, locked);
    }

    const user = await db
      .selectFrom('users')
      .select(['id', 'email', 'display_name', 'password_hash'])
      .where('email', '=', email)
      .executeTakeFirst();
    // Always run a full verification so unknown accounts are not distinguishable by timing.
    const valid = await verifyPassword(user?.password_hash ?? (await dummyHash()), password);

    if (!user || !valid) {
      await hitAll([
        [ipKey, POLICIES.loginIp],
        [acctKey, POLICIES.loginAccount],
      ]);
      await recordAudit(db, {
        event: 'login_failure',
        userId: user?.id,
        ip: request.ip,
      });
      return reply.code(401).send({ error: 'invalid_credentials' });
    }

    await resetAttempts(db, acctKey);
    await startSession(db, reply, env.JWT_ACCESS_SECRET, user.id);
    await recordAudit(db, { event: 'login_success', userId: user.id, ip: request.ip });
    return reply.send({ user: toPublic(user) });
  });

  app.post('/refresh', async (request: FastifyRequest, reply) => {
    const raw = request.cookies[REFRESH_COOKIE];
    const unauthorized = (): FastifyReply => {
      clearSessionCookies(reply);
      return reply.code(401).send({ error: 'unauthorized' });
    };
    if (!raw) return unauthorized();

    type Outcome =
      | { kind: 'invalid' }
      | { kind: 'reuse'; userId: string }
      | { kind: 'ok'; userId: string; familyId: string; familyExpiresAt: Date };

    const outcome = await db.transaction().execute(async (trx): Promise<Outcome> => {
      const row = await trx
        .selectFrom('refresh_tokens')
        .selectAll()
        .where('token_hash', '=', hashToken(raw))
        .forUpdate()
        .executeTakeFirst();
      if (!row) return { kind: 'invalid' };
      if (row.used_at) {
        // A rotated token came back: assume theft and kill the whole family.
        await trx
          .updateTable('refresh_tokens')
          .set({ revoked_at: new Date() })
          .where('family_id', '=', row.family_id)
          .where('revoked_at', 'is', null)
          .execute();
        return { kind: 'reuse', userId: row.user_id };
      }
      const now = new Date();
      if (row.revoked_at || row.expires_at <= now || row.family_expires_at <= now) {
        return { kind: 'invalid' };
      }
      await trx
        .updateTable('refresh_tokens')
        .set({ used_at: now })
        .where('id', '=', row.id)
        .execute();
      return {
        kind: 'ok',
        userId: row.user_id,
        familyId: row.family_id,
        familyExpiresAt: row.family_expires_at,
      };
    });

    if (outcome.kind === 'reuse') {
      await recordAudit(db, {
        event: 'refresh_reuse_detected',
        userId: outcome.userId,
        ip: request.ip,
      });
      return unauthorized();
    }
    if (outcome.kind === 'invalid') return unauthorized();

    await startSession(db, reply, env.JWT_ACCESS_SECRET, outcome.userId, {
      id: outcome.familyId,
      expiresAt: outcome.familyExpiresAt,
    });
    await recordAudit(db, { event: 'refresh', userId: outcome.userId, ip: request.ip });
    return reply.code(204).send();
  });

  app.post('/logout', async (request, reply) => {
    const raw = request.cookies[REFRESH_COOKIE];
    if (raw) {
      const row = await db
        .selectFrom('refresh_tokens')
        .select(['family_id', 'user_id'])
        .where('token_hash', '=', hashToken(raw))
        .executeTakeFirst();
      if (row) {
        await db
          .updateTable('refresh_tokens')
          .set({ revoked_at: new Date() })
          .where('family_id', '=', row.family_id)
          .where('revoked_at', 'is', null)
          .execute();
        await recordAudit(db, { event: 'logout', userId: row.user_id, ip: request.ip });
      }
    }
    clearSessionCookies(reply);
    return reply.code(204).send();
  });

  app.get('/me', async (request, reply) => {
    const userId = await authenticate(request, env.JWT_ACCESS_SECRET);
    if (!userId) return reply.code(401).send({ error: 'unauthorized' });
    const user = await db
      .selectFrom('users')
      .select(['id', 'email', 'display_name'])
      .where('id', '=', userId)
      .executeTakeFirst();
    if (!user) return reply.code(401).send({ error: 'unauthorized' });
    return reply.send({ user: toPublic(user) });
  });
}
