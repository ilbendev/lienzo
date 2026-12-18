import fastifyCookie from '@fastify/cookie';
import Fastify, { type FastifyInstance, type FastifyReply } from 'fastify';
import type { Writable } from 'node:stream';
import { registerAccountRoutes } from './account/routes.js';
import { requireAuth } from './auth/require-auth.js';
import { registerAuthRoutes } from './auth/routes.js';
import { registerBoardRoutes } from './boards/routes.js';
import { registerInviteRoutes } from './boards/invites.js';
import { registerWeb } from './web.js';
import { registerVersionRoutes } from './boards/versions.js';
import { registerMemberRoutes } from './boards/members.js';
import type { Env } from './config/env.js';
import type { Db } from './db/client.js';
import { DEFAULT_LIMITS, type RealtimeLimits } from './realtime/config.js';
import { registerRealtimeRoutes } from './realtime/routes.js';
import { attachRealtime } from './realtime/server.js';
import { csrfGuard } from './security/csrf.js';
import { securityHeaders } from './security/headers.js';

export interface AppDeps {
  env: Env;
  db: Db;
  /** Directory with the built web app; when set, the server serves it. */
  webDist?: string;
  /** Lets tests capture log output. */
  logStream?: Writable;
  /** Overrides for the realtime limits; tests lower them to exercise the guards quickly. */
  limits?: Partial<RealtimeLimits>;
}

export function buildApp({
  env,
  db,
  logStream,
  limits: limitOverrides,
  webDist,
}: AppDeps): FastifyInstance {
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
    // Errors raised by the router itself (for example an over-long path parameter) bypass the error
    // handler below by default, and their text repeats the request path and an internal error code.
    frameworkErrors: (error, _request, reply): void => {
      const status = (error as { statusCode?: number }).statusCode;
      const code = typeof status === 'number' && status >= 400 && status < 500 ? status : 400;
      void (reply as unknown as FastifyReply).code(code).send({ error: 'invalid_request' });
    },
  });

  const limits: RealtimeLimits = { ...DEFAULT_LIMITS, ...limitOverrides };
  void app.register(fastifyCookie);
  app.decorateRequest('userId', '');
  app.addHook('onRequest', csrfGuard(env.ALLOWED_ORIGINS));
  app.addHook('onSend', securityHeaders(env.ALLOWED_ORIGINS));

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

  const realtime = attachRealtime(app, { db, env, limits });
  app.addHook('onClose', async () => {
    await realtime.close();
  });

  const protectedScope = requireAuth({ db, jwtSecret: env.JWT_ACCESS_SECRET });
  void app.register(
    (scope, _options, done) => {
      scope.addHook('preHandler', protectedScope);
      void scope.register(
        (boards, _o, next) => {
          registerBoardRoutes(boards, {
            db,
            onMembershipChange: (boardId: string) => realtime.revalidateBoard(boardId),
          });
          registerMemberRoutes(boards, {
            db,
            onMembershipChange: (boardId: string) => realtime.revalidateBoard(boardId),
          });
          registerRealtimeRoutes(boards, { db, limits });
          registerVersionRoutes(boards, { db, live: realtime });
          next();
        },
        { prefix: '/boards' },
      );
      registerInviteRoutes(scope, { db });
      void scope.register(
        (account, _o, next) => {
          registerAccountRoutes(account, { db });
          next();
        },
        { prefix: '/account' },
      );
      done();
    },
    { prefix: '/api' },
  );

  if (webDist) registerWeb(app, webDist);

  return app;
}
