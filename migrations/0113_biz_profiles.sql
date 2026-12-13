-- BIZ plans: brand cover and accent, contact line, profile view counts for analytics.
ALTER TABLE companies ADD COLUMN IF NOT EXISTS cover text NOT NULL DEFAULT '';
ALTER TABLE companies ADD COLUMN IF NOT EXISTS accent text NOT NULL DEFAULT '';
ALTER TABLE companies ADD COLUMN IF NOT EXISTS contact text NOT NULL DEFAULT '';
CREATE TABLE IF NOT EXISTS company_views (company_id bigint NOT NULL REFERENCES companies(id) ON DELETE CASCADE, day date NOT NULL DEFAULT current_date, n int NOT NULL DEFAULT 0, PRIMARY KEY (company_id, day));
INSERT INTO schema_migrations (version) VALUES ('0113_biz_profiles') ON CONFLICT DO NOTHING;
