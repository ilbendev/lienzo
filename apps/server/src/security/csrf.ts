import type { FastifyReply, FastifyRequest } from 'fastify';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
export const CSRF_HEADER = 'x-requested-with';
export const CSRF_VALUE = 'lienzo';

/**
 * State-changing requests must come from an allowed Origin, must not be cross-site according to
 * the browser (Sec-Fetch-Site), and must carry a custom header that simple cross-site forms
 * cannot set. SameSite=Strict cookies are a further layer, not the only one.
 */
export function csrfGuard(allowedOrigins: readonly string[]) {
  return (request: FastifyRequest, reply: FastifyReply, done: () => void): void => {
    if (SAFE_METHODS.has(request.method)) {
      done();
      return;
    }
    const origin = request.headers.origin;
    const fetchSite = request.headers['sec-fetch-site'];
    const ok =
      origin !== undefined &&
      allowedOrigins.includes(origin) &&
      (fetchSite === undefined || fetchSite === 'same-origin' || fetchSite === 'same-site') &&
      request.headers[CSRF_HEADER] === CSRF_VALUE;
    if (!ok) {
      void reply.code(403).send({ error: 'forbidden' });
      return;
    }
    done();
  };
}
