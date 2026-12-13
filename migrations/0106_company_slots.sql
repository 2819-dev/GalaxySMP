ALTER TABLE players ADD COLUMN IF NOT EXISTS extra_companies integer NOT NULL DEFAULT 0;
INSERT INTO schema_migrations (version) VALUES ('0106_company_slots') ON CONFLICT DO NOTHING;
