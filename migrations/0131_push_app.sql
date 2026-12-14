-- Phone notifications are tied to the app they were turned on in (the GalaxySMP site or the Galaxy Business app).
ALTER TABLE push_subscriptions ADD COLUMN IF NOT EXISTS app text NOT NULL DEFAULT 'site'
CREATE INDEX IF NOT EXISTS push_subscriptions_app_idx ON push_subscriptions (user_id, app)
INSERT INTO schema_migrations (version) VALUES ('0131_push_app') ON CONFLICT DO NOTHING
