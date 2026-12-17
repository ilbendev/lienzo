import type { ColumnType } from 'kysely';

/** A column the database fills in when the insert omits it. */
type Auto<T> = ColumnType<T, T | undefined, T>;

export interface UsersTable {
  id: Auto<string>;
  email: string;
  display_name: string;
  password_hash: string;
  created_at: Auto<Date>;
}

export interface RefreshTokensTable {
  id: Auto<string>;
  user_id: string;
  family_id: string;
  token_hash: Buffer;
  created_at: Auto<Date>;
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
  updated_at: Auto<Date>;
}

export interface AuditLogTable {
  id: Auto<string>;
  at: Auto<Date>;
  event: string;
  user_id: string | null;
  ip: string | null;
  meta: ColumnType<Record<string, unknown>, string, string>;
}

export interface BoardsTable {
  id: Auto<string>;
  name: string;
  created_at: Auto<Date>;
}

export interface BoardMembersTable {
  board_id: string;
  user_id: string;
  role: string;
  created_at: Auto<Date>;
}

export interface BoardInvitesTable {
  id: Auto<string>;
  board_id: string;
  token_hash: Buffer;
  role: string;
  created_by: string;
  created_at: Auto<Date>;
  expires_at: Date;
  revoked_at: Date | null;
}

export interface YdocStateTable {
  board_id: string;
  state: Buffer;
  updated_at: Auto<Date>;
}

export interface YdocUpdatesTable {
  id: Auto<string>;
  board_id: string;
  update: Buffer;
  created_at: Auto<Date>;
}

export interface WsTicketsTable {
  id: Auto<string>;
  token_hash: Buffer;
  user_id: string;
  board_id: string;
  expires_at: Date;
}

export interface BoardVersionsTable {
  id: Auto<string>;
  board_id: string;
  created_by: string | null;
  label: string;
  auto: Auto<boolean>;
  object_count: number;
  data: unknown;
  created_at: Auto<Date>;
}

export interface Database {
  board_versions: BoardVersionsTable;
  ydoc_state: YdocStateTable;
  ydoc_updates: YdocUpdatesTable;
  ws_tickets: WsTicketsTable;
  boards: BoardsTable;
  board_members: BoardMembersTable;
  board_invites: BoardInvitesTable;
  users: UsersTable;
  refresh_tokens: RefreshTokensTable;
  auth_throttle: AuthThrottleTable;
  audit_log: AuditLogTable;
}
