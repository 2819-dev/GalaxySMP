-- US-style companies (sole proprietorship, LLC, corporation), what they file, IDs and the records from the game.
ALTER TABLE companies ADD COLUMN IF NOT EXISTS entity text;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS entity_number text;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS report_due_at timestamptz;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS tax_due_at timestamptz;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS tax_from timestamptz;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS sales_stopped_at timestamptz;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS filing_notice text;
-- companies from before: public ones become corporations, private ones LLCs, for free. Banks, networks and agencies aren't registered.
UPDATE companies SET entity = CASE WHEN visibility = 'public' THEN 'corp' ELSE 'llc' END, entity_number = (CASE WHEN visibility = 'public' THEN 'INC-' ELSE 'LLC-' END) || lpad(id::text, 5, '0'), report_due_at = now() + interval '30 days', tax_due_at = now() + interval '30 days', tax_from = now() WHERE status = 'active' AND institution IS NULL AND entity IS NULL;
CREATE TABLE IF NOT EXISTS co_filings (id bigserial PRIMARY KEY, kind text NOT NULL, entity text NOT NULL, company_id bigint REFERENCES companies(id) ON DELETE CASCADE, xuid text NOT NULL, name text NOT NULL, user_id bigint, co_name text NOT NULL, ticker text NOT NULL, data jsonb NOT NULL DEFAULT '{}'::jsonb, fee_cents bigint NOT NULL DEFAULT 0, seed_cents bigint NOT NULL DEFAULT 0, status text NOT NULL DEFAULT 'pending', answer text NOT NULL DEFAULT '', decided_by text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now(), decided_at timestamptz);
CREATE UNIQUE INDEX IF NOT EXISTS co_filings_name ON co_filings (lower(co_name)) WHERE status = 'pending' AND kind = 'formation';
CREATE UNIQUE INDEX IF NOT EXISTS co_filings_ticker ON co_filings (ticker) WHERE status = 'pending' AND kind = 'formation';
CREATE UNIQUE INDEX IF NOT EXISTS co_filings_convert ON co_filings (company_id) WHERE status = 'pending' AND kind = 'convert';
CREATE INDEX IF NOT EXISTS co_filings_company ON co_filings (company_id, id DESC);
CREATE INDEX IF NOT EXISTS co_filings_who ON co_filings (xuid, id DESC);
CREATE TABLE IF NOT EXISTS gov_ids (xuid text PRIMARY KEY, name text NOT NULL, number text NOT NULL UNIQUE, status text NOT NULL DEFAULT 'valid', note text NOT NULL DEFAULT '', issued_by text NOT NULL DEFAULT '', issued_at timestamptz NOT NULL DEFAULT now(), changed_at timestamptz NOT NULL DEFAULT now());
INSERT INTO gov_ids (xuid, name, number, issued_by) SELECT xuid, max(owner_name), 'ID-' || upper(substr(md5('gsmp-id' || xuid), 1, 6)), 'Company owner' FROM (SELECT owner_xuid AS xuid, owner_name FROM companies WHERE status = 'active' AND institution IS NULL) o GROUP BY xuid ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS gov_records (xuid text PRIMARY KEY, data jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS gov_license_actions (id bigserial PRIMARY KEY, xuid text NOT NULL, action text NOT NULL, reason text NOT NULL DEFAULT '', by_name text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), done_at timestamptz);
CREATE INDEX IF NOT EXISTS gov_license_actions_open ON gov_license_actions (id) WHERE done_at IS NULL;
INSERT INTO schema_migrations (version) VALUES ('0170_us_business') ON CONFLICT DO NOTHING;
