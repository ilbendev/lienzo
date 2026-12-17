-- Compacted base state of a board document plus the updates appended since.
CREATE TABLE ydoc_state (
  board_id uuid PRIMARY KEY REFERENCES boards (id) ON DELETE CASCADE,
  state bytea NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE ydoc_updates (
  id bigserial PRIMARY KEY,
  board_id uuid NOT NULL REFERENCES boards (id) ON DELETE CASCADE,
  update bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ydoc_updates_board_idx ON ydoc_updates (board_id, id);

-- One-time WebSocket tickets. Only the SHA-256 is stored; consumption is a single DELETE.
CREATE TABLE ws_tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash bytea NOT NULL UNIQUE,
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  board_id uuid NOT NULL REFERENCES boards (id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
CREATE INDEX ws_tickets_user_idx ON ws_tickets (user_id);
