-- Town government: treasury, levels, utilities (power and water), building permits and local laws.
-- (Also in src/lib/autoschema.js, which runs it by itself.)
ALTER TABLE towns ADD COLUMN IF NOT EXISTS level integer NOT NULL DEFAULT 1;
ALTER TABLE towns ADD COLUMN IF NOT EXISTS treasury_cents bigint NOT NULL DEFAULT 0 CHECK (treasury_cents >= 0);
ALTER TABLE towns ADD COLUMN IF NOT EXISTS power_on boolean NOT NULL DEFAULT true;
ALTER TABLE towns ADD COLUMN IF NOT EXISTS water_on boolean NOT NULL DEFAULT true;
ALTER TABLE towns ADD COLUMN IF NOT EXISTS utility_cut boolean NOT NULL DEFAULT false;
ALTER TABLE towns ADD COLUMN IF NOT EXISTS utility_debt_cents bigint NOT NULL DEFAULT 0;
ALTER TABLE towns ADD COLUMN IF NOT EXISTS utility_due_at timestamptz NOT NULL DEFAULT (now() + interval '1 day');
ALTER TABLE towns ADD COLUMN IF NOT EXISTS permits_required boolean NOT NULL DEFAULT false;
ALTER TABLE towns ADD COLUMN IF NOT EXISTS warp jsonb;
CREATE TABLE IF NOT EXISTS town_ledger (id bigserial PRIMARY KEY, town_id bigint NOT NULL REFERENCES towns(id) ON DELETE CASCADE, cents bigint NOT NULL, kind text NOT NULL, memo text NOT NULL DEFAULT '', xuid text, name text, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS town_ledger_town_idx ON town_ledger (town_id, id DESC);
CREATE TABLE IF NOT EXISTS town_permits (id bigserial PRIMARY KEY, town_id bigint NOT NULL REFERENCES towns(id) ON DELETE CASCADE, xuid text NOT NULL, title text NOT NULL, details text NOT NULL DEFAULT '', plot_id text, x integer NOT NULL DEFAULT 0, z integer NOT NULL DEFAULT 0, size text NOT NULL DEFAULT '', status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'declined', 'cancelled', 'revoked')), mayor_ok boolean, staff_ok boolean, note text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now(), decided_at timestamptz);
CREATE INDEX IF NOT EXISTS town_permits_town_idx ON town_permits (town_id, status);
CREATE TABLE IF NOT EXISTS town_laws (town_id bigint NOT NULL REFERENCES towns(id) ON DELETE CASCADE, law text NOT NULL, enacted_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (town_id, law));
CREATE TABLE IF NOT EXISTS town_law_votes (id bigserial PRIMARY KEY, town_id bigint NOT NULL REFERENCES towns(id) ON DELETE CASCADE, law text NOT NULL, enact boolean NOT NULL, xuid text NOT NULL, status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'passed', 'failed')), ends_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), decided_at timestamptz);
CREATE UNIQUE INDEX IF NOT EXISTS town_law_votes_open_idx ON town_law_votes (town_id, law) WHERE status = 'open';
CREATE TABLE IF NOT EXISTS town_law_ballots (vote_id bigint NOT NULL REFERENCES town_law_votes(id) ON DELETE CASCADE, xuid text NOT NULL, yes boolean NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (vote_id, xuid));
INSERT INTO schema_migrations (version) VALUES ('0143_town_government') ON CONFLICT DO NOTHING;
