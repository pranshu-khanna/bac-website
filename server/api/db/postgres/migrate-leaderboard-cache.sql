-- Shared leaderboard cache (run as a role that can CREATE TABLE, e.g. postgres, on database bac_web).
-- After this, every API instance reads/writes these tables instead of local JSON files.

CREATE TABLE IF NOT EXISTS leaderboard_snapshot (
  id             SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  entries        JSONB NOT NULL DEFAULT '[]'::jsonb,
  total_players  INTEGER NOT NULL DEFAULT 0,
  display_limit  INTEGER NOT NULL DEFAULT 25,
  fetched_at     TIMESTAMPTZ
);

INSERT INTO leaderboard_snapshot (id) VALUES (1)
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS leaderboard_names (
  uscf_id     TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE leaderboard_snapshot TO bac_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE leaderboard_names TO bac_app;
