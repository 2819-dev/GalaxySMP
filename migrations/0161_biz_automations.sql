-- Galaxy Business automations (company HQ): automatic invoice reminders.
CREATE TABLE IF NOT EXISTS biz_automations (company_id bigint PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE, invoice_reminders boolean NOT NULL DEFAULT false, remind_days int NOT NULL DEFAULT 3, updated_by text NOT NULL DEFAULT '', updated_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE company_invoices ADD COLUMN IF NOT EXISTS reminders int NOT NULL DEFAULT 0;
ALTER TABLE company_invoices ADD COLUMN IF NOT EXISTS reminded_at timestamptz;
INSERT INTO schema_migrations (version) VALUES ('0161_biz_automations') ON CONFLICT DO NOTHING;
