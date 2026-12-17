-- Named and automatic snapshots of a board's objects. Content is stored as validated JSON
-- (never as a raw Yjs update), so a restore can only ever produce objects that pass the schema.
CREATE TABLE board_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  board_id uuid NOT NULL REFERENCES boards (id) ON DELETE CASCADE,
  created_by uuid REFERENCES users (id) ON DELETE SET NULL,
  label text NOT NULL,
  auto boolean NOT NULL DEFAULT false,
  object_count integer NOT NULL,
  data jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX board_versions_board_idx ON board_versions (board_id, created_at DESC);
