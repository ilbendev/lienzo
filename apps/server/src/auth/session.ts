import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Db } from '../db/client.js';
import {
  ACCESS_TTL_SECONDS,
  REFRESH_FAMILY_MAX_SECONDS,
  REFRESH_TTL_SECONDS,
  hashToken,
  newOpaqueToken,
  signAccessToken,
  verifyAccessToken,
} from '../security/tokens.js';

export const ACCESS_COOKIE = 'lienzo_at';
export const REFRESH_COOKIE = 'lienzo_rt';
const REFRESH_PATH = '/api/auth';

const cookieBase = { httpOnly: true, secure: true, sameSite: 'strict' } as const;

const addSeconds = (date: Date, seconds: number): Date => new Date(date.getTime() + seconds * 1000);

/** Creates (or rotates within) a refresh-token family and sets both cookies. */
export async function startSession(
  db: Db,
  reply: FastifyReply,
  jwtSecret: string,
  userId: string,
  family?: { id: string; expiresAt: Date },
): Promise<void> {
  const now = new Date();
  const familyId = family?.id ?? crypto.randomUUID();
  const familyExpires = family?.expiresAt ?? addSeconds(now, REFRESH_FAMILY_MAX_SECONDS);
  const expires = new Date(
    Math.min(addSeconds(now, REFRESH_TTL_SECONDS).getTime(), familyExpires.getTime()),
  );
  const refresh = newOpaqueToken();
  await db
    .insertInto('refresh_tokens')
    .values({
      user_id: userId,
      family_id: familyId,
      token_hash: hashToken(refresh),
      expires_at: expires,
      family_expires_at: familyExpires,
      used_at: null,
      revoked_at: null,
    })
    .execute();
  const access = await signAccessToken(userId, jwtSecret);
  void reply
    .setCookie(ACCESS_COOKIE, access, { ...cookieBase, path: '/', maxAge: ACCESS_TTL_SECONDS })
    .setCookie(REFRESH_COOKIE, refresh, {
      ...cookieBase,
      path: REFRESH_PATH,
      maxAge: Math.floor((expires.getTime() - now.getTime()) / 1000),
    });
}

export function clearSessionCookies(reply: FastifyReply): void {
  void reply
    .clearCookie(ACCESS_COOKIE, { ...cookieBase, path: '/' })
    .clearCookie(REFRESH_COOKIE, { ...cookieBase, path: REFRESH_PATH });
}

/** Returns the authenticated user id from the access cookie, or null. */
export async function authenticate(
  request: FastifyRequest,
  jwtSecret: string,
): Promise<string | null> {
  const token = request.cookies[ACCESS_COOKIE];
  return token ? verifyAccessToken(token, jwtSecret) : null;
}
