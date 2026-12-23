-- Public alerts: a notice with a level, on top of every page of the Government app until it runs out.
ALTER TABLE gov_notices ADD COLUMN IF NOT EXISTS level text NOT NULL DEFAULT '';
ALTER TABLE gov_notices ADD COLUMN IF NOT EXISTS until timestamptz;
INSERT INTO schema_migrations (version) VALUES ('0172_gov_alerts') ON CONFLICT DO NOTHING;
