import { sql } from 'kysely';
import type { Db } from '../db/client.js';

export interface ThrottlePolicy {
  /** Failures inside the window before the first lock. Must be >= 2. */
  threshold: number;
  windowSec: number;
  /** First lock duration; it doubles with each further failure. */
  baseLockSec: number;
  maxLockSec: number;
}

export const POLICIES = {
  loginAccount: { threshold: 5, windowSec: 900, baseLockSec: 30, maxLockSec: 900 },
  loginIp: { threshold: 20, windowSec: 900, baseLockSec: 30, maxLockSec: 900 },
  registerAccount: { threshold: 3, windowSec: 3600, baseLockSec: 600, maxLockSec: 3600 },
  inviteRedeemIp: { threshold: 10, windowSec: 900, baseLockSec: 60, maxLockSec: 900 },
  registerIp: { threshold: 10, windowSec: 3600, baseLockSec: 300, maxLockSec: 3600 },
} as const satisfies Record<string, ThrottlePolicy>;

/** Seconds left on an active lock for `key`, or 0 when it is not locked. */
export async function lockedForSeconds(db: Db, key: string): Promise<number> {
  const row = await db
    .selectFrom('auth_throttle')
    .select(sql<string>`ceil(extract(epoch from (locked_until - now())))`.as('secs'))
    .where('key', '=', key)
    .where('locked_until', '>', sql<Date>`now()`)
    .executeTakeFirst();
  return row ? Number(row.secs) : 0;
}

/**
 * Counts one attempt and applies progressive locking in a single atomic statement, so concurrent
 * requests cannot slip past the threshold.
 */
export async function recordAttempt(db: Db, key: string, policy: ThrottlePolicy): Promise<void> {
  const { threshold, windowSec, baseLockSec, maxLockSec } = policy;
  const expired = sql`(auth_throttle.window_start < now() - make_interval(secs => ${windowSec}::double precision)
    AND (auth_throttle.locked_until IS NULL OR auth_throttle.locked_until <= now()))`;
  const failures = sql`(CASE WHEN ${expired} THEN 1 ELSE auth_throttle.failures + 1 END)`;
  await sql`
    INSERT INTO auth_throttle (key, failures, window_start, updated_at)
    VALUES (${key}, 1, now(), now())
    ON CONFLICT (key) DO UPDATE SET
      failures = ${failures},
      window_start = CASE WHEN ${expired} THEN now() ELSE auth_throttle.window_start END,
      locked_until = CASE WHEN ${failures} >= ${threshold}::int
        THEN now() + make_interval(secs => LEAST(
          ${baseLockSec}::double precision * power(2, LEAST(${failures} - ${threshold}::int, 20)),
          ${maxLockSec}::double precision))
        ELSE auth_throttle.locked_until END,
      updated_at = now()`.execute(db);
}

export async function resetAttempts(db: Db, key: string): Promise<void> {
  await db.deleteFrom('auth_throttle').where('key', '=', key).execute();
}
