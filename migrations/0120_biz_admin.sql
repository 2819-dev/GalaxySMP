-- Galaxy Business staff tools: freeze a company, plus a flag column.
ALTER TABLE companies ADD COLUMN IF NOT EXISTS frozen_at timestamptz;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS frozen_reason text NOT NULL DEFAULT '';
INSERT INTO schema_migrations (version) VALUES ('0120_biz_admin') ON CONFLICT DO NOTHING;
