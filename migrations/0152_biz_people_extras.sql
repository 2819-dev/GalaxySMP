-- Galaxy Business: skill endorsements, recommendations, who viewed your profile (private browsing), post reactions and reposts
CREATE TABLE IF NOT EXISTS biz_endorsements (target_xuid text NOT NULL, skill text NOT NULL, endorser_xuid text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (target_xuid, skill, endorser_xuid));
CREATE INDEX IF NOT EXISTS biz_endorsements_endorser ON biz_endorsements (endorser_xuid);
CREATE TABLE IF NOT EXISTS biz_recommendations (id bigserial PRIMARY KEY, target_xuid text NOT NULL, author_xuid text NOT NULL, relation text NOT NULL DEFAULT '', body text NOT NULL, hidden boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE (target_xuid, author_xuid));
CREATE TABLE IF NOT EXISTS biz_profile_views (target_xuid text NOT NULL, viewer_xuid text NOT NULL, day date NOT NULL DEFAULT current_date, at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (target_xuid, viewer_xuid, day));
CREATE INDEX IF NOT EXISTS biz_profile_views_day ON biz_profile_views (target_xuid, day DESC);
CREATE TABLE IF NOT EXISTS biz_people_prefs (xuid text PRIMARY KEY, private_views boolean NOT NULL DEFAULT false, updated_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE biz_post_hearts ADD COLUMN IF NOT EXISTS reaction text NOT NULL DEFAULT 'like';
ALTER TABLE biz_posts ADD COLUMN IF NOT EXISTS repost_of bigint REFERENCES biz_posts(id) ON DELETE SET NULL;
ALTER TABLE biz_posts ADD COLUMN IF NOT EXISTS reposts integer NOT NULL DEFAULT 0;
INSERT INTO schema_migrations (version) VALUES ('0152_biz_people_extras') ON CONFLICT DO NOTHING;
