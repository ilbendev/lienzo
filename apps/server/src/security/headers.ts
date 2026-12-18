import type { FastifyReply, FastifyRequest } from 'fastify';

const API_CSP = "default-src 'none'; frame-ancestors 'none'";

/**
 * Policy for the web app itself: scripts, styles and connections only from this origin (plus the
 * WebSocket form of the allowed origins, because not every browser matches ws: against 'self'),
 * no inline code, no plugins, no framing, and no DOM string sinks that could become script.
 */
export function webCsp(allowedOrigins: readonly string[]): string {
  const sockets = allowedOrigins.map((origin) => origin.replace(/^http/, 'ws'));
  return [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self'",
    `connect-src ${["'self'", ...sockets].join(' ')}`,
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "object-src 'none'",
    "require-trusted-types-for 'script'",
  ].join('; ');
}

export function securityHeaders(allowedOrigins: readonly string[]) {
  const pageCsp = webCsp(allowedOrigins);
  return (
    request: FastifyRequest,
    reply: FastifyReply,
    _payload: unknown,
    done: () => void,
  ): void => {
    const isPage = (request.routeOptions.config as { web?: boolean } | undefined)?.web === true;
    void reply
      .header('X-Content-Type-Options', 'nosniff')
      .header('Referrer-Policy', 'no-referrer')
      .header('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()')
      .header('Cross-Origin-Opener-Policy', 'same-origin')
      .header('Cross-Origin-Resource-Policy', 'same-origin')
      .header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains')
      .header('Content-Security-Policy', isPage ? pageCsp : API_CSP);
    // API answers are never cached; pages set their own caching in the route.
    if (!isPage) void reply.header('Cache-Control', 'no-store');
    done();
  };
}
