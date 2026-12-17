import fastifyCookie from '@fastify/cookie';
import Fastify, { type FastifyInstance } from 'fastify';
import type { Writable } from 'node:stream';
import { registerAuthRoutes } from './auth/routes.js';
import type { Env } from './config/env.js';
import type { Db } from './db/client.js';
import { csrfGuard } from './security/csrf.js';
import { securityHeaders } from './security/headers.js';

export interface AppDeps {
  env: Env;
  db: Db;
  /** Lets tests capture log output. */
  logStream?: Writable;
}

export function buildApp({ env, db, logStream }: AppDeps): FastifyInstance {
  const app = Fastify({
    logger: {
      level: env.LOG_LEVEL,
      redact: {
        paths: [
          'req.headers.cookie',
          'req.headers.authorization',
          'res.headers["set-cookie"]',
          'req.body',
        ],
        censor: '[redacted]',
      },
      ...(logStream ? { stream: logStream } : {}),
    },
    trustProxy: env.TRUST_PROXY,
    bodyLimit: 16 * 1024,
  });

  void app.register(fastifyCookie);
  app.addHook('onRequest', csrfGuard(env.ALLOWED_ORIGINS));
  app.addHook('onSend', securityHeaders);

  app.setNotFoundHandler((_request, reply) => reply.code(404).send({ error: 'not_found' }));
  app.setErrorHandler((error, request, reply) => {
    const status =
      typeof (error as { statusCode?: unknown }).statusCode === 'number'
        ? (error as { statusCode: number }).statusCode
        : 500;
    if (status >= 500) request.log.error({ err: error }, 'unhandled error');
    return reply
      .code(status >= 400 && status < 500 ? status : 500)
      .send({ error: status >= 500 ? 'internal_error' : 'invalid_request' });
  });

  void app.register(
    (scope, _options, done) => {
      registerAuthRoutes(scope, { db, env });
      done();
    },
    { prefix: '/api/auth' },
  );

  return app;
}
