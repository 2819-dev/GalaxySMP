-- Bills go to the President after the vote: signed, vetoed, or law without a signature. Executive orders are laws without a vote.
ALTER TABLE gov_laws ADD COLUMN IF NOT EXISTS how text NOT NULL DEFAULT 'bill';
ALTER TABLE gov_laws ADD COLUMN IF NOT EXISTS signed_by text;
ALTER TABLE gov_laws ADD COLUMN IF NOT EXISTS sign_by timestamptz;
ALTER TABLE gov_laws ADD COLUMN IF NOT EXISTS note text NOT NULL DEFAULT '';
ALTER TABLE gov_laws DROP CONSTRAINT IF EXISTS gov_laws_status_check;
ALTER TABLE gov_laws ADD CONSTRAINT gov_laws_status_check CHECK (status IN ('voting', 'passed', 'active', 'rejected', 'vetoed', 'repealed', 'withdrawn'));
INSERT INTO schema_migrations (version) VALUES ('0171_bills') ON CONFLICT DO NOTHING;
