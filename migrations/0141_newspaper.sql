-- The Galaxy Gazette, the daily server newspaper (src/routes/newspaper.js).
-- (Also in src/lib/autoschema.js, which runs it by itself.)
CREATE TABLE IF NOT EXISTS newspaper_editions (id bigserial PRIMARY KEY, day date NOT NULL UNIQUE, number integer NOT NULL, headline text NOT NULL DEFAULT '', digest jsonb NOT NULL DEFAULT '{}'::jsonb, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS newspaper_articles (id bigserial PRIMARY KEY, user_id bigint REFERENCES users(id) ON DELETE SET NULL, xuid text, author text NOT NULL, title text NOT NULL, section text NOT NULL DEFAULT 'news', body text NOT NULL, status text NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'approved', 'rejected', 'published')), front boolean NOT NULL DEFAULT false, note text NOT NULL DEFAULT '', from_game boolean NOT NULL DEFAULT false, edition_id bigint REFERENCES newspaper_editions(id) ON DELETE SET NULL, reviewed_by bigint, reviewed_at timestamptz, published_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), deleted_at timestamptz);
CREATE INDEX IF NOT EXISTS newspaper_articles_status_idx ON newspaper_articles (status, id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS newspaper_articles_edition_idx ON newspaper_articles (edition_id);
CREATE INDEX IF NOT EXISTS newspaper_articles_user_idx ON newspaper_articles (user_id, id DESC);
CREATE INDEX IF NOT EXISTS newspaper_articles_xuid_idx ON newspaper_articles (xuid, id DESC);
INSERT INTO schema_migrations (version) VALUES ('0141_newspaper') ON CONFLICT DO NOTHING;
