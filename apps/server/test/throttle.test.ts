import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { inject } from 'vitest';
import { createDb, type Db } from '../src/db/client.js';
import { lockedForSeconds, recordAttempt, resetAttempts } from '../src/security/throttle.js';

let db: Db;
beforeAll(() => {
  db = createDb(inject('appDbUrl'), 5);
});
afterAll(async () => {
  await db.destroy();
});

const policy = { threshold: 3, windowSec: 60, baseLockSec: 10, maxLockSec: 80 };
const newKey = () => `test:${randomBytes(6).toString('hex')}`;

describe('progressive throttle', () => {
  it('does not lock below the threshold', async () => {
    const key = newKey();
    await recordAttempt(db, key, policy);
    await recordAttempt(db, key, policy);
    expect(await lockedForSeconds(db, key)).toBe(0);
  });

  it('doubles the lock for each further failure up to the cap', async () => {
    const key = newKey();
    const locks: number[] = [];
    for (let i = 0; i < 7; i += 1) {
      await recordAttempt(db, key, policy);
      locks.push(await lockedForSeconds(db, key));
    }
    expect(locks[0]).toBe(0);
    expect(locks[2]).toBeGreaterThan(5);
    expect(locks[2]).toBeLessThanOrEqual(10);
    expect(locks[3]).toBeGreaterThan(10);
    expect(locks[3]).toBeLessThanOrEqual(20);
    expect(Math.max(...locks)).toBeLessThanOrEqual(80);
  });

  it('counts concurrent attempts atomically', async () => {
    const key = newKey();
    await Promise.all(Array.from({ length: 10 }, () => recordAttempt(db, key, policy)));
    const row = await db
      .selectFrom('auth_throttle')
      .select('failures')
      .where('key', '=', key)
      .executeTakeFirstOrThrow();
    expect(row.failures).toBe(10);
  });

  it('starts a fresh window once it has expired and is unlocked', async () => {
    const key = newKey();
    for (let i = 0; i < 2; i += 1) await recordAttempt(db, key, policy);
    await db
      .updateTable('auth_throttle')
      .set({ window_start: new Date(Date.now() - 120_000) })
      .where('key', '=', key)
      .execute();
    await recordAttempt(db, key, policy);
    const row = await db
      .selectFrom('auth_throttle')
      .select('failures')
      .where('key', '=', key)
      .executeTakeFirstOrThrow();
    expect(row.failures).toBe(1);
  });

  it('reset clears the lock', async () => {
    const key = newKey();
    for (let i = 0; i < 3; i += 1) await recordAttempt(db, key, policy);
    expect(await lockedForSeconds(db, key)).toBeGreaterThan(0);
    await resetAttempts(db, key);
    expect(await lockedForSeconds(db, key)).toBe(0);
  });
});

describe('database privileges of the app role', () => {
  it('cannot alter or delete audit records, nor create tables', async () => {
    await db
      .insertInto('audit_log')
      .values({ event: 'x', user_id: null, ip: null, meta: '{}' })
      .execute();
    await expect(db.deleteFrom('audit_log').execute()).rejects.toThrow(/permission denied/);
    await expect(db.updateTable('audit_log').set({ event: 'y' }).execute()).rejects.toThrow(
      /permission denied/,
    );
    const { sql } = await import('kysely');
    await expect(sql`CREATE TABLE evil (id int)`.execute(db)).rejects.toThrow(/permission denied/);
  });
});
