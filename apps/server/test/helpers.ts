import { randomBytes } from 'node:crypto';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { Writable } from 'node:stream';
import { inject } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadEnv, type Env } from '../src/config/env.js';
import { createDb, type Db } from '../src/db/client.js';
import type { RealtimeLimits } from '../src/realtime/config.js';

export const ORIGIN = 'http://localhost:5173';
export const STRONG_PASSWORD = 'correct horse battery staple 42';

export interface TestApp {
  app: FastifyInstance;
  db: Db;
  env: Env;
  logs: string[];
  close: () => Promise<void>;
}

export async function makeApp(
  overrides: Record<string, string> = {},
  limits: Partial<RealtimeLimits> = {},
  webDist?: string,
): Promise<TestApp> {
  const env = loadEnv({
    NODE_ENV: 'test',
    DATABASE_URL: inject('appDbUrl'),
    JWT_ACCESS_SECRET: randomBytes(48).toString('base64url'),
    ALLOWED_ORIGINS: ORIGIN,
    LOG_LEVEL: 'info',
    ...overrides,
  });
  const logs: string[] = [];
  const logStream = new Writable({
    write(chunk: Buffer, _encoding, callback) {
      logs.push(chunk.toString());
      callback();
    },
  });
  const db = createDb(env.DATABASE_URL, 5);
  const app = buildApp({ env, db, logStream, limits, ...(webDist ? { webDist } : {}) });
  await app.ready();
  return {
    app,
    db,
    env,
    logs,
    close: async () => {
      await app.close();
      await db.destroy();
    },
  };
}

export const uniqueEmail = (): string => `user-${randomBytes(6).toString('hex')}@example.com`;
export const uniqueIp = (): string => {
  const [a, b, c] = randomBytes(3);
  return `10.${String(a)}.${String(b)}.${String(c)}`;
};

export interface Sent {
  body?: unknown;
  cookies?: Record<string, string>;
  ip?: string;
  headers?: Record<string, string | undefined>;
}

/** Sends a request as a well-behaved same-origin browser would; override headers to simulate abuse. */
export function send(
  app: FastifyInstance,
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  url: string,
  sent: Sent = {},
): Promise<LightMyRequestResponse> {
  const merged: Record<string, string | undefined> = {
    origin: ORIGIN,
    'sec-fetch-site': 'same-origin',
    'x-requested-with': 'lienzo',
    ...sent.headers,
  };
  const headers = Object.fromEntries(
    Object.entries(merged).filter((entry): entry is [string, string] => entry[1] !== undefined),
  );
  return app.inject({
    method,
    url,
    headers,
    ...(sent.body === undefined ? {} : { payload: sent.body as object }),
    cookies: sent.cookies ?? {},
    remoteAddress: sent.ip ?? '127.0.0.1',
  });
}

export function cookieValue(res: LightMyRequestResponse, name: string): string | undefined {
  return res.cookies.find((cookie) => cookie.name === name)?.value;
}

export async function registerUser(
  t: TestApp,
  ip = uniqueIp(),
  email = uniqueEmail(),
  password = STRONG_PASSWORD,
): Promise<{ email: string; password: string; ip: string; res: LightMyRequestResponse }> {
  const res = await post(t.app, '/api/auth/register', {
    ip,
    body: { email, displayName: 'Test User', password },
  });
  return { email, password, ip, res };
}

export const post = (app: FastifyInstance, url: string, sent: Sent = {}) =>
  send(app, 'POST', url, sent);

export interface Actor {
  id: string;
  email: string;
  password: string;
  cookies: Record<string, string>;
}

/** Registers a user and returns its id and session cookies. */
export async function newActor(t: TestApp): Promise<Actor> {
  const { res, email, password } = await registerUser(t);
  const body = res.json<{ user: { id: string } }>();
  return {
    id: body.user.id,
    email,
    password,
    cookies: {
      lienzo_at: cookieValue(res, 'lienzo_at') ?? '',
      lienzo_rt: cookieValue(res, 'lienzo_rt') ?? '',
    },
  };
}

/** Inserts a board straight into the database, with the given members. */
export async function seedBoard(
  t: TestApp,
  owner: Actor,
  members: { actor: Actor; role: 'editor' | 'viewer' }[] = [],
): Promise<string> {
  const board = await t.db
    .insertInto('boards')
    .values({ name: 'Seeded board' })
    .returning('id')
    .executeTakeFirstOrThrow();
  await t.db
    .insertInto('board_members')
    .values([
      { board_id: board.id, user_id: owner.id, role: 'owner' },
      ...members.map((m) => ({ board_id: board.id, user_id: m.actor.id, role: m.role })),
    ])
    .execute();
  return board.id;
}

export async function seedInvite(
  t: TestApp,
  boardId: string,
  createdBy: Actor,
  options: { role?: 'editor' | 'viewer'; expiresAt?: Date; revoked?: boolean } = {},
): Promise<{ id: string; token: string }> {
  const token = randomBytes(32).toString('base64url');
  const { hashToken } = await import('../src/security/tokens.js');
  const row = await t.db
    .insertInto('board_invites')
    .values({
      board_id: boardId,
      token_hash: hashToken(token),
      role: options.role ?? 'editor',
      created_by: createdBy.id,
      expires_at: options.expiresAt ?? new Date(Date.now() + 3_600_000),
      revoked_at: options.revoked ? new Date() : null,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  return { id: row.id, token };
}
