-- Company management: private companies and invites, employees, filing fees, industries, a management log.
ALTER TABLE companies ADD COLUMN IF NOT EXISTS visibility text NOT NULL DEFAULT 'public';
ALTER TABLE companies ADD COLUMN IF NOT EXISTS industry text NOT NULL DEFAULT 'other';
ALTER TABLE companies ADD COLUMN IF NOT EXISTS filing_cents bigint NOT NULL DEFAULT 0;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS last_payroll_at timestamptz;
CREATE TABLE IF NOT EXISTS company_invites (company_id bigint NOT NULL REFERENCES companies(id) ON DELETE CASCADE, xuid text NOT NULL, name text NOT NULL, invited_by text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (company_id, xuid));
CREATE TABLE IF NOT EXISTS company_employees (company_id bigint NOT NULL REFERENCES companies(id) ON DELETE CASCADE, xuid text NOT NULL, name text NOT NULL, title text NOT NULL DEFAULT 'Employee', wage_cents bigint NOT NULL DEFAULT 0, hired_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (company_id, xuid));
CREATE TABLE IF NOT EXISTS company_log (id bigserial PRIMARY KEY, company_id bigint NOT NULL REFERENCES companies(id) ON DELETE CASCADE, actor text NOT NULL, action text NOT NULL, detail text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS company_log_idx ON company_log (company_id, id DESC);
INSERT INTO schema_migrations (version) VALUES ('0108_company_management') ON CONFLICT DO NOTHING;
