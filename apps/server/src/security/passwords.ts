import argon2 from 'argon2';
import { isCommonPassword } from './common-passwords.js';

/** OWASP minimum for argon2id: 19 MiB memory, 2 iterations, 1 lane. See ADR-007. */
const OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
} as const;

export function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, OPTIONS);
}

export async function verifyPassword(hash: string, password: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, password);
  } catch {
    return false;
  }
}

let dummy: Promise<string> | undefined;
/** A valid hash to verify against when the account does not exist, so timing stays similar. */
export function dummyHash(): Promise<string> {
  dummy ??= hashPassword('not-a-real-account-password');
  return dummy;
}

export type PasswordProblem = 'common' | 'contains_identity';

export function checkPasswordPolicy(
  password: string,
  identity: { email: string; displayName: string },
): PasswordProblem | null {
  if (isCommonPassword(password)) return 'common';
  const lower = password.toLowerCase();
  const local = identity.email.split('@')[0] ?? '';
  const name = identity.displayName.toLowerCase();
  if ((local.length >= 4 && lower.includes(local)) || (name.length >= 4 && lower.includes(name))) {
    return 'contains_identity';
  }
  return null;
}
