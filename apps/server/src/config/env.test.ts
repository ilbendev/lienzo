import { describe, expect, it } from 'vitest';
import { loadEnv } from './env.js';

const valid = {
  DATABASE_URL: 'postgres://app:pw@localhost:5432/lienzo',
  JWT_ACCESS_SECRET: 'x'.repeat(40),
  ALLOWED_ORIGINS: 'http://localhost:5173',
};

describe('loadEnv', () => {
  it('parses a valid environment and applies defaults', () => {
    const env = loadEnv(valid);
    expect(env.PORT).toBe(3000);
    expect(env.ALLOWED_ORIGINS).toEqual(['http://localhost:5173']);
  });

  it('fails fast when a secret is missing or too short', () => {
    expect(() => loadEnv({ ...valid, JWT_ACCESS_SECRET: 'short' })).toThrow(/JWT_ACCESS_SECRET/);
    expect(() => loadEnv({})).toThrow(/Invalid environment/);
  });

  it('rejects origins with paths or wildcards', () => {
    expect(() => loadEnv({ ...valid, ALLOWED_ORIGINS: 'http://localhost:5173/app' })).toThrow();
    expect(() => loadEnv({ ...valid, ALLOWED_ORIGINS: '*' })).toThrow();
  });

  it('rejects placeholder secrets in production', () => {
    expect(() =>
      loadEnv({ ...valid, NODE_ENV: 'production', JWT_ACCESS_SECRET: 'change-me'.padEnd(40, 'x') }),
    ).toThrow(/placeholder/);
  });
});
