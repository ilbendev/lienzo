import { createHash, randomBytes } from 'node:crypto';
import { jwtVerify, SignJWT } from 'jose';

export const ACCESS_TTL_SECONDS = 10 * 60;
export const REFRESH_TTL_SECONDS = 7 * 24 * 60 * 60;
export const REFRESH_FAMILY_MAX_SECONDS = 30 * 24 * 60 * 60;

const ISSUER = 'lienzo';
const AUDIENCE = 'lienzo-web';

/** 256 bits of randomness; the raw value only ever lives in the user's cookie. */
export function newOpaqueToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashToken(token: string): Buffer {
  return createHash('sha256').update(token).digest();
}

export function hashForKey(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

const key = (secret: string): Uint8Array => new TextEncoder().encode(secret);

export function signAccessToken(userId: string, secret: string): Promise<string> {
  return new SignJWT({})
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(userId)
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(`${String(ACCESS_TTL_SECONDS)}s`)
    .sign(key(secret));
}

/** Returns the user id, or null for anything invalid (bad signature, expired, wrong alg...). */
export async function verifyAccessToken(token: string, secret: string): Promise<string | null> {
  try {
    const { payload } = await jwtVerify(token, key(secret), {
      algorithms: ['HS256'],
      issuer: ISSUER,
      audience: AUDIENCE,
    });
    return payload.sub ?? null;
  } catch {
    return null;
  }
}
