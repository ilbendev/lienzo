import type { Db } from '../db/client.js';

export type AuditEvent =
  | 'register'
  | 'register_blocked'
  | 'login_success'
  | 'login_failure'
  | 'login_blocked'
  | 'refresh'
  | 'refresh_reuse_detected'
  | 'logout'
  | 'board_created'
  | 'board_renamed'
  | 'board_deleted'
  | 'member_role_changed'
  | 'member_removed'
  | 'member_left'
  | 'invite_created'
  | 'invite_revoked'
  | 'invite_redeemed'
  | 'invite_redeem_failed'
  | 'invite_redeem_blocked'
  | 'account_deleted'
  | 'data_exported'
  | 'version_created'
  | 'version_restored'
  | 'version_deleted'
  | 'ws_write_denied';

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
