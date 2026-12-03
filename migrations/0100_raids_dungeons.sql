-- Boss raids (scheduled from the Events calendar) and co-op dungeons (fastest-clear boards).
ALTER TABLE events DROP CONSTRAINT IF EXISTS events_kind_check;
ALTER TABLE events ADD CONSTRAINT events_kind_check CHECK (kind IN ('event', 'bedwars', 'build', 'party', 'update', 'raid'));

CREATE TABLE IF NOT EXISTS raids (
  id          bigserial PRIMARY KEY,
  boss        text NOT NULL,
  title       text NOT NULL,
  status      text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'live', 'won', 'failed', 'cancelled', 'missed')),
  starts_at   timestamptz NOT NULL,
  started_at  timestamptz,
  ended_at    timestamptz,
  seconds     integer,
  hp_max      integer,
  hp_left     integer,
  players     integer NOT NULL DEFAULT 0,
  top         jsonb NOT NULL DEFAULT '[]'::jsonb,
  note        text NOT NULL DEFAULT '',
  event_id    bigint REFERENCES events(id) ON DELETE SET NULL,
  created_by  bigint REFERENCES users(id) ON DELETE SET NULL,
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS raids_status_idx ON raids (status, starts_at);

CREATE TABLE IF NOT EXISTS raid_damage (
  raid_id   bigint NOT NULL REFERENCES raids(id) ON DELETE CASCADE,
  xuid      text NOT NULL,
  name      text NOT NULL,
  damage    integer NOT NULL DEFAULT 0,
  hits      integer NOT NULL DEFAULT 0,
  last_hit  boolean NOT NULL DEFAULT false,
  PRIMARY KEY (raid_id, xuid)
);
CREATE INDEX IF NOT EXISTS raid_damage_xuid_idx ON raid_damage (xuid);

CREATE TABLE IF NOT EXISTS dungeon_runs (
  id          bigserial PRIMARY KEY,
  difficulty  text NOT NULL CHECK (difficulty IN ('easy', 'normal', 'hard')),
  seconds     integer NOT NULL,
  party       integer NOT NULL DEFAULT 1,
  deaths      integer NOT NULL DEFAULT 0,
  finished_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS dungeon_runs_best_idx ON dungeon_runs (difficulty, seconds);
CREATE TABLE IF NOT EXISTS dungeon_run_players (
  run_id  bigint NOT NULL REFERENCES dungeon_runs(id) ON DELETE CASCADE,
  xuid    text NOT NULL,
  name    text NOT NULL,
  deaths  integer NOT NULL DEFAULT 0,
  PRIMARY KEY (run_id, xuid)
);
CREATE INDEX IF NOT EXISTS dungeon_run_players_xuid_idx ON dungeon_run_players (xuid);

INSERT INTO schema_migrations (version) VALUES ('0100_raids_dungeons') ON CONFLICT DO NOTHING;
