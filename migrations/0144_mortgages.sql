-- Mortgages (src/routes/mortgages.js): a bank loan that pays for a plot or an apartment in game, paid back weekly.
ALTER TABLE bank_loans DROP CONSTRAINT IF EXISTS bank_loans_kind_check;
ALTER TABLE bank_loans ADD CONSTRAINT bank_loans_kind_check CHECK (kind IN ('personal', 'business', 'mortgage'));
ALTER TABLE bank_loans ADD COLUMN IF NOT EXISTS plot_id text;
ALTER TABLE bank_loans ADD COLUMN IF NOT EXISTS plot_label text;
ALTER TABLE bank_loans ADD COLUMN IF NOT EXISTS price_cents bigint;
ALTER TABLE bank_loans ADD COLUMN IF NOT EXISTS down_cents bigint;
ALTER TABLE bank_loans ADD COLUMN IF NOT EXISTS ref text;
ALTER TABLE bank_loans ADD COLUMN IF NOT EXISTS foreclosed_at timestamptz;
CREATE UNIQUE INDEX IF NOT EXISTS bank_loans_ref ON bank_loans (ref) WHERE ref IS NOT NULL;
CREATE INDEX IF NOT EXISTS bank_loans_mortgages ON bank_loans (status) WHERE kind = 'mortgage';
INSERT INTO schema_migrations (version) VALUES ('0144_mortgages') ON CONFLICT DO NOTHING;
