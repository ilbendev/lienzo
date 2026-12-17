import { randomBytes } from 'node:crypto';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { Writable } from 'node:stream';
import { inject } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadEnv, type Env } from '../src/config/env.js';
import { createDb, type Db } from '../src/db/client.js';

export const ORIGIN = 'http://localhost:5173';
export const STRONG_PASSWORD = 'correct horse battery staple 42';

export interface TestApp {
  app: FastifyInstance;
  db: Db;
  env: Env;
  logs: string[];
  close: () => Promise<void>;
}

export async function makeApp(overrides: Record<string, string> = {}): Promise<TestApp> {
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
  const app = buildApp({ env, db, logStream });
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

/** POST as a well-behaved same-origin browser would; override headers to simulate abuse. */
export function post(
  app: FastifyInstance,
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
    method: 'POST',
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
