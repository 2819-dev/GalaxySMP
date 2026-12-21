-- Automatic payday: the Founder can let wages pay themselves once a day (from the Founder's balance).
ALTER TABLE companies ADD COLUMN IF NOT EXISTS auto_payroll boolean NOT NULL DEFAULT false;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS auto_payroll_tried_at timestamptz;
INSERT INTO schema_migrations (version) VALUES ('0132_auto_payroll') ON CONFLICT DO NOTHING;
