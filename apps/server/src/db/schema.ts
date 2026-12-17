import type { ColumnType, Generated } from 'kysely';

export interface UsersTable {
  id: Generated<string>;
  email: string;
  display_name: string;
  password_hash: string;
  created_at: Generated<Date>;
}

export interface RefreshTokensTable {
  id: Generated<string>;
  user_id: string;
  family_id: string;
  token_hash: Buffer;
  created_at: Generated<Date>;
  expires_at: Date;
  family_expires_at: Date;
  used_at: Date | null;
  revoked_at: Date | null;
}

export interface AuthThrottleTable {
  key: string;
  failures: number;
  window_start: Date;
  locked_until: Date | null;
  updated_at: Generated<Date>;
}

export interface AuditLogTable {
  id: Generated<string>;
  at: Generated<Date>;
  event: string;
  user_id: string | null;
  ip: string | null;
  meta: ColumnType<Record<string, unknown>, string, string>;
}

export interface Database {
  users: UsersTable;
  refresh_tokens: RefreshTokensTable;
  auth_throttle: AuthThrottleTable;
  audit_log: AuditLogTable;
}
