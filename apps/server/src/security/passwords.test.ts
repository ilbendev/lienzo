import { describe, expect, it } from 'vitest';
import { checkPasswordPolicy, hashPassword, verifyPassword } from './passwords.js';

const identity = { email: 'ana.lopez@example.com', displayName: 'Ana Lopez' };

describe('password hashing', () => {
  it('uses argon2id with the documented parameters', async () => {
    const hash = await hashPassword('a long and unusual passphrase');
    expect(hash.startsWith('$argon2id$v=19$m=19456,t=2,p=1$')).toBe(true);
    expect(await verifyPassword(hash, 'a long and unusual passphrase')).toBe(true);
    expect(await verifyPassword(hash, 'another passphrase entirely')).toBe(false);
  });

  it('treats a corrupt hash as a failed verification, not an exception', async () => {
    expect(await verifyPassword('not-a-hash', 'whatever')).toBe(false);
  });
});

describe('password policy', () => {
  it.each(['password1234', 'Password123456', 'qwertyuiop12', '111111111111', '123456789012'])(
    'rejects common password %s',
    (password) => {
      expect(checkPasswordPolicy(password, identity)).toBe('common');
    },
  );

  it('rejects passwords containing the user identity', () => {
    expect(checkPasswordPolicy('xx-ana.lopez-xx-7', identity)).toBe('contains_identity');
    expect(checkPasswordPolicy('my ana lopez secret', identity)).toBe('contains_identity');
  });

  it('accepts a long unrelated passphrase', () => {
    expect(checkPasswordPolicy('correct horse battery staple 42', identity)).toBeNull();
  });
});
