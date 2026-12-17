import type { Db } from '../db/client.js';

export type AuditEvent =
  | 'register'
  | 'register_blocked'
  | 'login_success'
  | 'login_failure'
  | 'login_blocked'
  | 'refresh'
  | 'refresh_reuse_detected'
  | 'logout';

/** Meta must never contain passwords, tokens or board content. Keep it to short identifiers. */
export async function recordAudit(
  db: Db,
  entry: {
    event: AuditEvent;
    userId?: string | undefined;
    ip: string;
    meta?: Record<string, string | number | boolean>;
  },
): Promise<void> {
  await db
    .insertInto('audit_log')
    .values({
      event: entry.event,
      user_id: entry.userId ?? null,
      ip: entry.ip,
      meta: JSON.stringify(entry.meta ?? {}),
    })
    .execute();
}
