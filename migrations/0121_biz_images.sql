-- Galaxy Business pictures (talent portfolios, showcase posts, project references): small downsized images kept in the database.
CREATE TABLE IF NOT EXISTS biz_images (id bigserial PRIMARY KEY, user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE, mime text NOT NULL, w int NOT NULL, h int NOT NULL, data bytea NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS biz_images_user_idx ON biz_images (user_id, id DESC);
INSERT INTO schema_migrations (version) VALUES ('0121_biz_images') ON CONFLICT DO NOTHING;
